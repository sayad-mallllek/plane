/**
 * Forward to triage / Close in service: only on a request that
 * is with Service (status -3), for whoever opens requests or triages.
 * Same rule as the server (modules/solicitacao/no-atendimento.rules.ts).
 * Run with `bun test core/components/inbox/content`.
 */
import { describe, expect, it } from "bun:test";
import { isDecisaoNoAtendimento, STATUS_NO_ATENDIMENTO } from "@/components/inbox/content/decisao-no-atendimento";

describe("isDecisaoNoAtendimento", () => {
  it("in service, for Service: shows", () => {
    expect(isDecisaoNoAtendimento({ status: STATUS_NO_ATENDIMENTO, can: (a) => a === "intake.create" })).toBe(true);
  });

  it("whoever triages also decides", () => {
    expect(isDecisaoNoAtendimento({ status: STATUS_NO_ATENDIMENTO, can: (a) => a === "intake.review" })).toBe(true);
  });

  it("already in triage or without the action: does not show", () => {
    expect(isDecisaoNoAtendimento({ status: -2, can: () => true })).toBe(false);
    expect(isDecisaoNoAtendimento({ status: STATUS_NO_ATENDIMENTO, can: () => false })).toBe(false);
  });
});
