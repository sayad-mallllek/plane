/**
 * Whoever accepts or refuses a request in triage is whoever has the action
 * `intake.review` in the permissions matrix, not only the system administrator:
 * Quality triages by default, and the screen button must obey the same cut
 * as the server.
 */
import { describe, expect, it } from "bun:test";
import { isTriagemPermitida, STATUS_QUE_AGUARDAM_TRIAGEM } from "./triagem-permitida";

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);

describe("isTriagemPermitida", () => {
  it("allows with intake.review while the request awaits triage", () => {
    for (const status of STATUS_QUE_AGUARDAM_TRIAGEM) {
      expect(isTriagemPermitida({ can: can(["intake.review"]), status })).toBe(true);
    }
  });

  it("denies without the action, even for whoever opens requests", () => {
    expect(isTriagemPermitida({ can: can(["intake.create"]), status: -2 })).toBe(false);
  });

  it("denies when the request was already accepted, refused or duplicated", () => {
    for (const status of [-1, 1, 2, 3]) {
      expect(isTriagemPermitida({ can: can(["intake.review"]), status })).toBe(false);
    }
  });

  // 11/23/2026: the urgent strip takes any role to the urgent request.
  it("with intake.review_urgent, decides only the urgent request", () => {
    const quemDecideUrgente = can(["intake.review_urgent"]);
    expect(isTriagemPermitida({ can: quemDecideUrgente, status: -2, priority: "urgent" })).toBe(true);
    expect(isTriagemPermitida({ can: quemDecideUrgente, status: -2, priority: "high" })).toBe(false);
    expect(isTriagemPermitida({ can: quemDecideUrgente, status: -2 })).toBe(false);
    expect(isTriagemPermitida({ can: quemDecideUrgente, status: 1, priority: "urgent" })).toBe(false);
  });

  it("denies while the status has not arrived", () => {
    expect(isTriagemPermitida({ can: can(["intake.review"]), status: undefined })).toBe(false);
  });
});
