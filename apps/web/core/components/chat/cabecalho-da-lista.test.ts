/**
 * Header of the "Conversations" list: the management actions sit in a menu so the
 * header fits in the sidebar, and each one appears by its chat action
 * (manager: `chat.ver_todas`; dashboard: `chat.relatorios`; settings:
 * `chat.configurar` or `chat.frases_do_espaco`). Run with
 * `bun test core/components/chat/cabecalho-da-lista`.
 */
import { describe, expect, it } from "bun:test";
import { findAcoesDoMenu } from "@/components/chat/cabecalho-da-lista";

const NENHUMA = { canVerTodas: false, canVerRelatorios: false, hasConfiguracao: false };

describe("findAcoesDoMenu", () => {
  it("with the three actions: manager, dashboard and settings, in that order", () => {
    expect(findAcoesDoMenu({ canVerTodas: true, canVerRelatorios: true, hasConfiguracao: true })).toEqual([
      "gerenciador",
      "dashboard",
      "configuracoes",
    ]);
  });

  it("with none, there is no menu", () => {
    expect(findAcoesDoMenu(NENHUMA)).toEqual([]);
  });

  it("each item follows its action", () => {
    expect(findAcoesDoMenu({ ...NENHUMA, canVerTodas: true })).toEqual(["gerenciador"]);
    expect(findAcoesDoMenu({ ...NENHUMA, canVerRelatorios: true })).toEqual(["dashboard"]);
    expect(findAcoesDoMenu({ ...NENHUMA, hasConfiguracao: true })).toEqual(["configuracoes"]);
  });
});
