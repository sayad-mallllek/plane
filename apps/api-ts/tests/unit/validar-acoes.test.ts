/**
 * Validation of the action lists that reach the roles API (permissions of a
 * role and per-person exceptions). Each error comes back with the field `path`, so the
 * screen can mark the right row. Pure function, no database.
 */
import { describe, expect, it } from "bun:test";
import { findActionErrors } from "@modules/roles/validar-acoes";

const TODAS = ["issue.view", "issue.priority", "role.manage"];

describe("findActionErrors", () => {
  it("a valid list generates no error", () => {
    expect(findActionErrors({ granted: ["issue.view"] }, TODAS)).toEqual([]);
  });

  it("a field that is not a list becomes an error on the field itself", () => {
    expect(findActionErrors({ granted: "issue.view" }, TODAS)).toEqual([
      { path: "granted", message: "Provide a list of permissions." },
    ]);
  });

  it("an action outside the catalog points to the position", () => {
    expect(findActionErrors({ granted: ["issue.view", "nao.existe"] }, TODAS)).toEqual([
      { path: "granted[1]", message: "Unknown permission." },
    ]);
  });

  it("does not grant what the requester does not have", () => {
    expect(findActionErrors({ granted: ["role.manage"] }, ["issue.view"])).toEqual([
      { path: "granted[0]", message: "You cannot grant a permission you do not have." },
    ]);
  });

  it("denying does not require having the permission", () => {
    expect(findActionErrors({ revoked: ["role.manage"] }, ["issue.view"], { grantFields: ["granted"] })).toEqual([]);
  });

  it("a missing field is ignored", () => {
    expect(findActionErrors({}, TODAS)).toEqual([]);
  });
});
