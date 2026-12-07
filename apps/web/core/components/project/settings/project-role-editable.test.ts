import { describe, expect, it } from "bun:test";
import { isProjectMemberRemovable, isProjectRoleEditable } from "./project-role-editable";

describe("isProjectRoleEditable", () => {
  it("whoever has member.manage changes another system member's role", () => {
    expect(isProjectRoleEditable({ canManageMembers: true, isCurrentUser: false, isRowWorkspaceAdmin: false })).toBe(
      true
    );
  });

  it("without member.manage, no row is editable", () => {
    expect(isProjectRoleEditable({ canManageMembers: false, isCurrentUser: false, isRowWorkspaceAdmin: false })).toBe(
      false
    );
  });

  it("nobody changes their own role in the system", () => {
    expect(isProjectRoleEditable({ canManageMembers: true, isCurrentUser: true, isRowWorkspaceAdmin: false })).toBe(
      false
    );
  });

  it("a workspace admin is admin in every system: their row does not change", () => {
    expect(isProjectRoleEditable({ canManageMembers: true, isCurrentUser: false, isRowWorkspaceAdmin: true })).toBe(
      false
    );
  });
});

describe("isProjectMemberRemovable", () => {
  it("whoever has member.manage removes another member", () => {
    expect(isProjectMemberRemovable({ canManageMembers: true, isCurrentUser: false })).toBe(true);
  });

  it("any member leaves the system through their own row", () => {
    expect(isProjectMemberRemovable({ canManageMembers: false, isCurrentUser: true })).toBe(true);
  });

  it("without member.manage, another member's row has no action", () => {
    expect(isProjectMemberRemovable({ canManageMembers: false, isCurrentUser: false })).toBe(false);
  });
});
