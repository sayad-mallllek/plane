/**
 * Screen decisions about the ticket that combine more than one matrix action.
 * Pure: receives the `can` from `useMyWorkspaceActions`. Run with `bun test core/lib/permissoes`.
 */
import { describe, expect, it } from "bun:test";
import {
  isIntakeOnlyOperator,
  isIssueDeleteAllowed,
  isIssueEditAllowed,
  isSolicitacaoNoLugarDoChamado,
} from "./regras-de-chamado";

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);

describe("isIssueEditAllowed", () => {
  it("edits if they can edit any ticket or their own", () => {
    expect(isIssueEditAllowed(can(["issue.edit.all"]))).toBe(true);
    expect(isIssueEditAllowed(can(["issue.edit.own"]))).toBe(true);
  });

  it("denies those who only open requests", () => {
    expect(isIssueEditAllowed(can(["intake.create", "comment.create"]))).toBe(false);
  });
});

describe("isIssueDeleteAllowed", () => {
  it("deletes any ticket with issue.delete.all", () => {
    expect(isIssueDeleteAllowed(can(["issue.delete.all"]), false)).toBe(true);
  });

  it("deletes their own only with issue.delete.own", () => {
    expect(isIssueDeleteAllowed(can(["issue.delete.own"]), true)).toBe(true);
    expect(isIssueDeleteAllowed(can(["issue.delete.own"]), false)).toBe(false);
    expect(isIssueDeleteAllowed(can([]), true)).toBe(false);
  });
});

describe("isIntakeOnlyOperator", () => {
  it("is whoever opens a request and does not create a ticket", () => {
    expect(isIntakeOnlyOperator(can(["intake.create"]))).toBe(true);
    expect(isIntakeOnlyOperator(can(["intake.create", "issue.create"]))).toBe(false);
    expect(isIntakeOnlyOperator(can([]))).toBe(false);
  });
});

describe("isSolicitacaoNoLugarDoChamado", () => {
  it("anyone who only opens requests sees the request modal on EVERY create button", () => {
    expect(isSolicitacaoNoLugarDoChamado(can(["intake.create"]), false)).toBe(true);
  });

  it("anyone who creates tickets stays in the ticket modal", () => {
    expect(isSolicitacaoNoLugarDoChamado(can(["intake.create", "issue.create"]), false)).toBe(false);
  });

  it("editing an existing ticket never becomes a request", () => {
    expect(isSolicitacaoNoLugarDoChamado(can(["intake.create"]), true)).toBe(false);
  });
});
