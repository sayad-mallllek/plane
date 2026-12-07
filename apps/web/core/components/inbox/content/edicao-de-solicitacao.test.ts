/**
 * Who edits the content of a triage request: whoever triages
 * (`intake.review`) edits any of them; whoever opened the request edits their own,
 * as long as they still open requests (`intake.create`), the same cut as the PATCH of the
 * request in api-ts.
 */
import { describe, expect, it } from "bun:test";
import { isIntakeEditAllowed } from "./edicao-de-solicitacao";

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);

describe("isIntakeEditAllowed", () => {
  it("allows whoever triages, even without having opened the request", () => {
    expect(isIntakeEditAllowed({ can: can(["intake.review"]), isOwner: false })).toBe(true);
  });

  it("allows whoever opened it and opens requests", () => {
    expect(isIntakeEditAllowed({ can: can(["intake.create"]), isOwner: true })).toBe(true);
  });

  it("denies whoever opens requests but did not open this one", () => {
    expect(isIntakeEditAllowed({ can: can(["intake.create"]), isOwner: false })).toBe(false);
  });

  it("denies whoever opened it but lost the triage actions", () => {
    expect(isIntakeEditAllowed({ can: can(["issue.view"]), isOwner: true })).toBe(false);
  });
});
