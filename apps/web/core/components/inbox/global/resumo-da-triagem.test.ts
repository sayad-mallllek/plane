/**
 * Number on the Request/Triage menu: requests the person opened that are already
 * resolved and that they have not seen yet (`GET .../global-intake-issues/resumo/`).
 * Opening the resolved request marks it as seen, only for whoever opened it.
 * Run with `bun test core/components/inbox/global`.
 */
import { describe, expect, it } from "bun:test";
import {
  isEventoDoResumoDaTriagem,
  isMarcarComoVisto,
  isSolicitacaoResolvida,
  readResolvidasNaoVistas,
} from "./resumo-da-triagem";

describe("readResolvidasNaoVistas", () => {
  it("reads the number the API returns", () => {
    expect(readResolvidasNaoVistas({ resolvidas_nao_vistas: 3 })).toBe(3);
  });

  it("with no response yet, it is zero (the menu does not show the number)", () => {
    expect(readResolvidasNaoVistas(undefined)).toBe(0);
  });
});

describe("isEventoDoResumoDaTriagem", () => {
  it("request or ticket change recalculates (completing the ticket resolves the request)", () => {
    expect(isEventoDoResumoDaTriagem({ entity: "intake", action: "update" })).toBe(true);
    expect(isEventoDoResumoDaTriagem({ entity: "issue", action: "update" })).toBe(true);
  });

  it("comment, message board and the like do not touch the number", () => {
    expect(isEventoDoResumoDaTriagem({ entity: "comment", action: "create" })).toBe(false);
    expect(isEventoDoResumoDaTriagem({ entity: "mural", action: "create" })).toBe(false);
  });
});

describe("isSolicitacaoResolvida", () => {
  it("handled, or accepted with the ticket completed", () => {
    expect(isSolicitacaoResolvida(3, "started")).toBe(true);
    expect(isSolicitacaoResolvida(1, "completed")).toBe(true);
  });

  it("accepted in progress, pending, refused and duplicate do not", () => {
    expect(isSolicitacaoResolvida(1, "started")).toBe(false);
    expect(isSolicitacaoResolvida(-2, "triage")).toBe(false);
    expect(isSolicitacaoResolvida(-1, "completed")).toBe(false);
    expect(isSolicitacaoResolvida(2, undefined)).toBe(false);
  });
});

describe("isMarcarComoVisto", () => {
  it("whoever opened the resolved request marks it", () => {
    expect(isMarcarComoVisto({ autorId: "ana", userId: "ana", isResolvida: true })).toBe(true);
  });

  it("another person does not mark it", () => {
    expect(isMarcarComoVisto({ autorId: "ana", userId: "bia", isResolvida: true })).toBe(false);
  });

  it("request without a team author (portal) or still in progress does not mark", () => {
    expect(isMarcarComoVisto({ autorId: null, userId: "ana", isResolvida: true })).toBe(false);
    expect(isMarcarComoVisto({ autorId: "ana", userId: undefined, isResolvida: true })).toBe(false);
    expect(isMarcarComoVisto({ autorId: "ana", userId: "ana", isResolvida: false })).toBe(false);
  });
});
