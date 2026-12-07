/**
 * What the screen shows comes from the action matrix (`GET /workspaces/:slug/roles/me/`:
 * role + per-person exceptions), the same one api-ts checks. The store keeps the
 * response per workspace and answers `canDo` for components and for other stores
 * (pages), without a fixed role-level list.
 * Run with `bun test core/store/user`.
 */
import { describe, expect, it } from "bun:test";
import { UserPermissionStore } from "@/plane-web/store/user/permission.store";

const SLUG = "quality";
const SISTEMA = "sistema-sac";

const buildStore = (permissions: string[]) => {
  const store = new UserPermissionStore({ router: { workspaceSlug: SLUG, projectId: SISTEMA } } as any);
  store.rolesService = {
    me: async () => ({ role: { id: "r", key: "qualidade", level: 8 }, permissions, granted: [], revoked: [] }),
  } as any;
  return store;
};

describe("BaseUserPermissionStore.canDo", () => {
  it("denies while the matrix has not arrived", () => {
    expect(buildStore(["issue.create"]).canDo("issue.create", SLUG)).toBe(false);
  });

  it("answers from the matrix once loaded", async () => {
    const store = buildStore(["issue.create", "intake.review"]);
    await store.fetchMyWorkspaceActions(SLUG);
    expect(store.canDo("intake.review", SLUG)).toBe(true);
    expect(store.canDo("project.create", SLUG)).toBe(false);
  });

  it("accepts a list (any one allows it) and uses the route workspace when none is given", async () => {
    const store = buildStore(["posatendimento.verify"]);
    await store.fetchMyWorkspaceActions(SLUG);
    expect(store.canDo(["posatendimento.record", "posatendimento.verify"])).toBe(true);
  });

  it("in the system, requires participating in it beyond the action", async () => {
    const store = buildStore(["issue.create"]);
    await store.fetchMyWorkspaceActions(SLUG);
    expect(store.canDoInProject("issue.create", SLUG, SISTEMA)).toBe(false);
    store.workspaceProjectsPermissions = { [SLUG]: { [SISTEMA]: 8 } } as any;
    expect(store.canDoInProject("issue.create", SLUG, SISTEMA)).toBe(true);
    expect(store.canDoInProject("project.settings", SLUG, SISTEMA)).toBe(false);
  });
});

describe("call arity", () => {
  it("canDo and canDoInProject accept, on the same store, calls with and without slug or system", async () => {
    const store = buildStore(["issue.create"]);
    await store.fetchMyWorkspaceActions(SLUG);
    store.workspaceProjectsPermissions = { [SLUG]: { [SISTEMA]: 15 } } as any;
    expect(store.canDo("issue.create")).toBe(true);
    expect(store.canDo("issue.create", SLUG)).toBe(true);
    expect(store.canDoInProject("issue.create")).toBe(true);
    expect(store.canDoInProject("issue.create", SLUG)).toBe(true);
    expect(store.canDoInProject("issue.create", SLUG, SISTEMA)).toBe(true);
    expect(store.canDoInProject("issue.create", SLUG, "outro")).toBe(false);
  });
});
