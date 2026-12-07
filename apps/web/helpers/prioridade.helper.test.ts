/**
 * Urgent ticket (stalled customer): the single rule that the board, the list,
 * the urgent strip and the TV panel use to highlight the card.
 * Run with `bun test helpers/prioridade.helper.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { isPrioridadeUrgente } from "@/helpers/prioridade.helper";

describe("isPrioridadeUrgente", () => {
  it("only urgent priority counts", () => {
    expect(isPrioridadeUrgente("urgent")).toBe(true);
    expect(isPrioridadeUrgente("high")).toBe(false);
    expect(isPrioridadeUrgente("none")).toBe(false);
  });

  it("without priority it is not urgent", () => {
    expect(isPrioridadeUrgente(null)).toBe(false);
    expect(isPrioridadeUrgente(undefined)).toBe(false);
  });
});
