/**
 * Who decides (accepts, rejects, postpones, duplicates) a request: whoever triages
 * (`intake.review`) always; whoever has `intake.review_urgent` only when the request
 * is urgent, which is what the urgent strip opens to everyone. No database.
 */
import { describe, expect, it } from "bun:test";
import { readAcoesQueDecidemATriagem } from "@modules/solicitacao/decisao-da-triagem.rules";

describe("readAcoesQueDecidemATriagem", () => {
  it("urgent request: whoever triages or whoever decides urgent", () => {
    expect(readAcoesQueDecidemATriagem("urgent")).toEqual(["intake.review", "intake.review_urgent"]);
  });

  it("request without urgency: only whoever triages", () => {
    for (const prioridade of ["high", "medium", "low", "none", null, undefined]) {
      expect(readAcoesQueDecidemATriagem(prioridade)).toEqual(["intake.review"]);
    }
  });
});
