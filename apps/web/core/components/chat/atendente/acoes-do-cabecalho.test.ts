/**
 * Header of the open conversation: which actions the conversation offers (by state and
 * by the chat actions in the matrix) and which stay visible or go to the "More" menu
 * depending on the header width. At 1366 px the buttons overlapped the
 * customer name. Run with `bun test core/components/chat/atendente/acoes-do-cabecalho`.
 */
import { describe, expect, it } from "bun:test";
import {
  LARGURA_COM_ROTULO,
  LARGURA_COMPLETA,
  findAcoesDaConversa,
  splitAcoesPorLargura,
} from "@/components/chat/atendente/acoes-do-cabecalho";

const TODAS = { canAbrirChamado: true, canPausar: true, canTransferir: true, canEncerrar: true };
const NENHUMA = { canAbrirChamado: false, canPausar: false, canTransferir: false, canEncerrar: false };

const withSessao = (status: string, extra: { channel?: string; issue_label?: string | null } = {}) => ({
  status,
  channel: extra.channel ?? "whatsapp",
  issue_label: extra.issue_label ?? null,
});

describe("findAcoesDaConversa", () => {
  it("conversation in the queue: take over, link, ticket and transfer", () => {
    expect(findAcoesDaConversa(withSessao("queued"), TODAS)).toEqual(["assumir", "link", "chamado", "transferir"]);
  });

  it("active conversation: everything but take over, in screen order", () => {
    expect(findAcoesDaConversa(withSessao("active"), TODAS)).toEqual([
      "link",
      "chamado",
      "pausar",
      "alerta",
      "transferir",
      "encerrar",
    ]);
  });

  it("paused conversation: resume without the no-reply customer alert", () => {
    expect(findAcoesDaConversa(withSessao("paused"), TODAS)).toEqual([
      "link",
      "chamado",
      "pausar",
      "transferir",
      "encerrar",
    ]);
  });

  it("without the chat actions only the link and the alert remain", () => {
    expect(findAcoesDaConversa(withSessao("active"), NENHUMA)).toEqual(["link", "alerta"]);
  });

  it("already open ticket shows even without being able to open another", () => {
    expect(findAcoesDaConversa(withSessao("active", { issue_label: "SUP-12" }), NENHUMA)).toEqual([
      "link",
      "chamado",
      "alerta",
    ]);
  });

  it("call has its own panel: only link and transfer in the header", () => {
    expect(findAcoesDaConversa(withSessao("active", { channel: "phone" }), TODAS)).toEqual(["link", "transferir"]);
  });

  it("closed conversation: link and ticket, without transfer or close", () => {
    expect(findAcoesDaConversa(withSessao("closed"), TODAS)).toEqual(["link", "chamado"]);
  });

  it("conversation with the robot can be taken over and cannot be transferred", () => {
    expect(findAcoesDaConversa(withSessao("bot"), TODAS)).toEqual(["assumir", "link", "chamado"]);
  });
});

describe("splitAcoesPorLargura", () => {
  const ATIVA = ["link", "chamado", "pausar", "alerta", "transferir", "encerrar"] as const;

  it("wide header shows all actions with a label and has no menu", () => {
    expect(splitAcoesPorLargura(ATIVA, LARGURA_COMPLETA)).toEqual({
      visiveis: [...ATIVA],
      noMenu: [],
      isOnlyIcone: false,
    });
  });

  it("medium header keeps the main ones visible and sends the others to the menu", () => {
    expect(splitAcoesPorLargura(ATIVA, LARGURA_COMPLETA - 1)).toEqual({
      visiveis: ["chamado", "encerrar"],
      noMenu: ["link", "pausar", "alerta", "transferir"],
      isOnlyIcone: false,
    });
  });

  it("narrow header shows the main ones with an icon only", () => {
    expect(splitAcoesPorLargura(ATIVA, LARGURA_COM_ROTULO - 1)).toEqual({
      visiveis: ["chamado", "encerrar"],
      noMenu: ["link", "pausar", "alerta", "transferir"],
      isOnlyIcone: true,
    });
  });

  it("take over is primary: stays visible in the queue conversation", () => {
    expect(splitAcoesPorLargura(["assumir", "link", "chamado", "transferir"], LARGURA_COM_ROTULO).visiveis).toEqual([
      "assumir",
      "chamado",
    ]);
  });

  it("before measuring (width 0) it already fits, with icons only", () => {
    expect(splitAcoesPorLargura(["link"], 0)).toEqual({ visiveis: [], noMenu: ["link"], isOnlyIcone: true });
  });
});
