/**
 * Does the action apply to whoever is logged in? System role + per-person
 * exceptions (the same as the backend: denial beats the grant and the role). Pure.
 * Run with `bun test core/lib/permissoes`.
 */
import { describe, expect, it } from "bun:test";
import { isActionAllowed, isRequiredActionAllowed } from "./acao-efetiva";

describe("isActionAllowed", () => {
  it("follows the role when there is no exception", () => {
    expect(isActionAllowed("issue.view", ["issue.view"], undefined)).toBe(true);
    expect(isActionAllowed("issue.priority", ["issue.view"], undefined)).toBe(false);
  });

  it("a per-person grant allows it", () => {
    expect(isActionAllowed("issue.priority", [], { granted: ["issue.priority"], revoked: [] })).toBe(true);
  });

  it("a per-person denial beats the role and the grant", () => {
    expect(
      isActionAllowed("chat.atender", ["chat.atender"], { granted: ["chat.atender"], revoked: ["chat.atender"] })
    ).toBe(false);
  });
});

const can = (permitidas: string[]) => (acao: string) => permitidas.includes(acao);

describe("isRequiredActionAllowed", () => {
  it("with no required action, being a member is enough", () => {
    expect(isRequiredActionAllowed(undefined, can([]))).toBe(true);
    expect(isRequiredActionAllowed([], can([]))).toBe(true);
  });

  it("a required action follows the matrix", () => {
    expect(isRequiredActionAllowed("report.view", can(["report.view"]))).toBe(true);
    expect(isRequiredActionAllowed("report.view", can(["issue.view"]))).toBe(false);
  });

  it("action list: any one of them allows it", () => {
    const exigidas = ["posatendimento.record", "posatendimento.verify"];
    expect(isRequiredActionAllowed(exigidas, can(["posatendimento.verify"]))).toBe(true);
    expect(isRequiredActionAllowed(exigidas, can(["issue.view"]))).toBe(false);
  });
});
