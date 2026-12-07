/**
 * Screen rules for calls: readable duration, status label, filter by
 * channel and the ticket built from the call. Pure.
 * Run with `bun test core/components/chat/ligacoes`.
 */
import { describe, expect, it } from "bun:test";
import {
  CANAL_FILTROS,
  buildChamadoDaLigacao,
  formatDuracao,
  groupErrosPorCampo,
  isLigacao,
  statusDaLigacaoLabel,
} from "@/components/chat/ligacoes/ligacao-helpers";

describe("formatDuracao", () => {
  it("shows seconds, minutes and hours in a short form", () => {
    expect(formatDuracao(null)).toBe("");
    expect(formatDuracao(0)).toBe("0s");
    expect(formatDuracao(45)).toBe("45s");
    expect(formatDuracao(300)).toBe("5min");
    expect(formatDuracao(303)).toBe("5min 03s");
    expect(formatDuracao(3725)).toBe("1h 02min");
  });
});

describe("statusDaLigacaoLabel", () => {
  it("translates the PBX status", () => {
    expect(statusDaLigacaoLabel("answered")).toBe("Answered");
    expect(statusDaLigacaoLabel("missed")).toBe("Missed");
    expect(statusDaLigacaoLabel("outro")).toBe("outro");
  });
});

describe("filter by channel", () => {
  it("offers all, conversations and calls", () => {
    expect(CANAL_FILTROS.map((f) => f.value)).toEqual(["", "whatsapp,native", "phone"]);
  });

  it("recognizes the call by the channel", () => {
    expect(isLigacao({ channel: "phone" })).toBe(true);
    expect(isLigacao({ channel: "whatsapp" })).toBe(false);
  });
});

describe("groupErrosPorCampo", () => {
  it("puts the server message in the field it points to", () => {
    expect(
      groupErrosPorCampo({
        detail: "Confira os campos destacados.",
        errors: [
          { path: "descricao", message: "Descreva o que o cliente pediu." },
          { path: "ramais[1].extension", message: "Ramal repetido." },
        ],
      })
    ).toEqual({ descricao: "Descreva o que o cliente pediu.", "ramais[1].extension": "Ramal repetido." });
  });

  it("error without fields marks nothing", () => {
    expect(groupErrosPorCampo({ detail: "x" })).toEqual({});
    expect(groupErrosPorCampo(undefined)).toEqual({});
  });
});

describe("buildChamadoDaLigacao", () => {
  const base = {
    protocol: "20260922-0001",
    clientName: "Maria",
    clientPhone: "5567999990000",
    descricao: "Erro <b>na</b> guia",
    entityId: "ent-1",
    chatUrl: "http://app/quality/chat-view/20260922-0001",
  };

  it("carries the customer, the description and the entity", () => {
    const chamado = buildChamadoDaLigacao(base);
    expect(chamado.name).toBe("Call 20260922-0001: Maria");
    expect(chamado.entity_id).toBe("ent-1");
    expect(chamado.description_html).toContain("Erro &lt;b&gt;na&lt;/b&gt; guia");
    expect(chamado.description_html).toContain('href="http://app/quality/chat-view/20260922-0001"');
    expect(chamado.description_html).not.toContain("—");
  });

  it("without a name uses the phone and without an entity does not send the field", () => {
    const chamado = buildChamadoDaLigacao({ ...base, clientName: null, entityId: null, descricao: null });
    expect(chamado.name).toBe("Call 20260922-0001: 5567999990000");
    expect("entity_id" in chamado).toBe(false);
  });
});
