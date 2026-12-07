/**
 * The ticket outline on the board, in the list and in triage: the "stalled
 * customer" (urgent) and, since 11/23/2026, the one returned to Quality (reopened
 * or "Não atendido") while waiting for triage.
 */
import { describe, expect, it } from "bun:test";
import { isChamadoEmDestaque } from "@/helpers/destaque-do-chamado.helper";

describe("isChamadoEmDestaque", () => {
  it("urgent has an outline", () => {
    expect(isChamadoEmDestaque({ priority: "urgent", is_devolvido: false })).toBe(true);
  });

  it("returned has an outline, even with high priority", () => {
    expect(isChamadoEmDestaque({ priority: "high", is_devolvido: true })).toBe(true);
  });

  it("the others do not", () => {
    expect(isChamadoEmDestaque({ priority: "high", is_devolvido: false })).toBe(false);
    expect(isChamadoEmDestaque({ priority: null })).toBe(false);
  });
});
