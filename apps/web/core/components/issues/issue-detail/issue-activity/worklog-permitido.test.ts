/**
 * The log hours button in the ticket activity follows the actions matrix:
 * whoever edits any ticket logs on all of them; whoever edits their own
 * logs on the tickets they are assigned to. A triage request has no
 * hours log.
 */
import { describe, expect, it } from "bun:test";
import { isWorklogAllowed } from "./worklog-permitido";

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);

describe("isWorklogAllowed", () => {
  it("allows with issue.edit.all even without being assigned", () => {
    expect(isWorklogAllowed({ can: can(["issue.edit.all"]), isAssigned: false, isIntakeIssue: false })).toBe(true);
  });

  it("allows the assignee who edits their own tickets", () => {
    expect(isWorklogAllowed({ can: can(["issue.edit.own"]), isAssigned: true, isIntakeIssue: false })).toBe(true);
  });

  it("denies whoever edits their own but is not assigned", () => {
    expect(isWorklogAllowed({ can: can(["issue.edit.own"]), isAssigned: false, isIntakeIssue: false })).toBe(false);
  });

  it("denies the assignee without any edit action", () => {
    expect(isWorklogAllowed({ can: can(["issue.view"]), isAssigned: true, isIntakeIssue: false })).toBe(false);
  });

  it("denies on a triage request", () => {
    expect(isWorklogAllowed({ can: can(["issue.edit.all"]), isAssigned: true, isIntakeIssue: true })).toBe(false);
  });
});
