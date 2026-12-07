import { describe, expect, it } from "bun:test";
import { buildMemberMenuActions } from "./member-menu-actions";

describe("buildMemberMenuActions", () => {
  it("whoever has workspace.members resets the password, freezes and removes another active member", () => {
    expect(buildMemberMenuActions({ canManageMembers: true, isCurrentUser: false, isSuspended: false })).toEqual([
      "reset-password",
      "freeze",
      "remove",
    ]);
  });

  it("a suspended member can only be removed", () => {
    expect(buildMemberMenuActions({ canManageMembers: true, isCurrentUser: false, isSuspended: true })).toEqual([
      "remove",
    ]);
  });

  it("on their own row they can only leave the workspace, even with workspace.members", () => {
    expect(buildMemberMenuActions({ canManageMembers: true, isCurrentUser: true, isSuspended: false })).toEqual([
      "remove",
    ]);
  });

  it("without workspace.members, the person can only leave the workspace from their own row", () => {
    expect(buildMemberMenuActions({ canManageMembers: false, isCurrentUser: true, isSuspended: false })).toEqual([
      "remove",
    ]);
  });

  it("without workspace.members, another member's row has no action", () => {
    expect(buildMemberMenuActions({ canManageMembers: false, isCurrentUser: false, isSuspended: false })).toEqual([]);
  });
});
