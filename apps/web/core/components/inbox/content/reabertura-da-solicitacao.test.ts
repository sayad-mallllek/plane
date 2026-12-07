/**
 * Who sees the Reopen button on the refused request (11/23/2026): the customer did not
 * accept the refusal. Same cut as the server
 * (`apps/api-ts/src/modules/solicitacao/reabertura-da-solicitacao.rules.ts`):
 * whoever opened it, Service (intake.create) or whoever triages (intake.review).
 */
import { describe, expect, it } from "bun:test";
import { isReaberturaPermitida } from "@/components/inbox/content/reabertura-da-solicitacao";

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);
const RECUSADA = -1;

describe("isReaberturaPermitida", () => {
  it("refused: whoever opened it, Service or whoever triages reopens", () => {
    expect(isReaberturaPermitida({ status: RECUSADA, isQuemAbriu: true, can: can([]) })).toBe(true);
    expect(isReaberturaPermitida({ status: RECUSADA, isQuemAbriu: false, can: can(["intake.create"]) })).toBe(true);
    expect(isReaberturaPermitida({ status: RECUSADA, isQuemAbriu: false, can: can(["intake.review"]) })).toBe(true);
  });

  it("refused, without having opened it and without the action: does not reopen", () => {
    expect(isReaberturaPermitida({ status: RECUSADA, isQuemAbriu: false, can: can(["issue.view"]) })).toBe(false);
  });

  it("only the refused one is reopened", () => {
    for (const status of [-3, -2, 0, 1, 2, 3, undefined]) {
      expect(isReaberturaPermitida({ status, isQuemAbriu: true, can: can(["intake.review"]) })).toBe(false);
    }
  });
});
