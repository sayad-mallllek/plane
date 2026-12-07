/**
 * Name of each bar item: the catalog one, except those that change with the
 * action matrix of whoever is viewing (today, the requests: Triagem or Solicitação).
 * Run with `bun test core/components/workspace/sidebar`.
 */
import { describe, expect, it } from "bun:test";
import {
  WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS,
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS,
} from "@plane/constants";
import { ROTULO_DA_TRIAGEM } from "@/components/inbox/global/rotulo-da-triagem";
import { readRotuloDoItemDaBarra } from "./rotulo-do-item-da-barra";

const withAcoes =
  (...acoes: string[]) =>
  (acao: string) =>
    acoes.includes(acao);

describe("readRotuloDoItemDaBarra", () => {
  const triagem = WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS["global-intake"];

  it("the requests become Solicitação for whoever only opens requests", () => {
    expect(readRotuloDoItemDaBarra(triagem, withAcoes("intake.create"))).toBe(ROTULO_DA_TRIAGEM.solicitacao);
  });

  it("the requests become Triagem for whoever triages", () => {
    expect(readRotuloDoItemDaBarra(triagem, withAcoes("intake.review"))).toBe(ROTULO_DA_TRIAGEM.triagem);
  });

  it("the other items use the catalog name", () => {
    const sistemas = WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["projects"];
    expect(readRotuloDoItemDaBarra(sistemas, withAcoes())).toBe(sistemas.labelTranslationKey);
  });
});
