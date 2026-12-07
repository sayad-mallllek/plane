/**
 * The request opens in a drawer to the right of the global list, without changing screens
 * (11/23/2026). It can toggle to full screen and back.
 */
import { describe, expect, it } from "bun:test";
import { buildSolicitacaoAberta, readProximoModo } from "@/components/inbox/global/modo-da-gaveta";

describe("readProximoModo", () => {
  it("alterna entre a lateral e a tela cheia", () => {
    expect(readProximoModo("lateral")).toBe("tela-cheia");
    expect(readProximoModo("tela-cheia")).toBe("lateral");
  });
});

describe("buildSolicitacaoAberta", () => {
  it("the system and the ticket of the clicked row", () => {
    expect(buildSolicitacaoAberta({ project: { id: "p1" }, issue: { id: "i1" } })).toEqual({
      projectId: "p1",
      issueId: "i1",
    });
  });

  it("row without a system or without a ticket does not open anything", () => {
    expect(buildSolicitacaoAberta({ project: null, issue: { id: "i1" } })).toBeNull();
    expect(buildSolicitacaoAberta({ project: { id: "p1" }, issue: null })).toBeNull();
  });
});
