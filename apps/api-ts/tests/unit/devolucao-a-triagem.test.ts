/**
 * Request returned to Quality (reopened or "Não atendido", 23/11/2026):
 * comes back with high priority and stays marked as returned while awaiting
 * triage, so it comes first in the list, with an outline and a label.
 */
import { describe, expect, it } from "bun:test";
import { isDevolvido, readPrioridadeDoDevolvido } from "@modules/solicitacao/devolucao-a-triagem.rules";

describe("readPrioridadeDoDevolvido", () => {
  it("becomes high", () => {
    for (const prioridade of ["none", "low", "medium", "high", null]) {
      expect(readPrioridadeDoDevolvido(prioridade)).toBe("high");
    }
  });

  it("urgent stays urgent", () => {
    expect(readPrioridadeDoDevolvido("urgent")).toBe("urgent");
  });
});

describe("isDevolvido", () => {
  const devolvidoEm = new Date("2026-11-23T10:00:00Z");

  it("returned and still in triage", () => {
    expect(isDevolvido({ devolvidoEm, grupoDaEtapa: "triage" })).toBe(true);
  });

  it("left triage: already handled", () => {
    expect(isDevolvido({ devolvidoEm, grupoDaEtapa: "started" })).toBe(false);
  });

  it("never returned", () => {
    expect(isDevolvido({ devolvidoEm: null, grupoDaEtapa: "triage" })).toBe(false);
  });
});
