/**
 * Scoping of the plugin and widget gateways: every query is bound to the given
 * workspace and, for issues, to the projects the user participates in (the same
 * rule as the workspace issue listing). Also the plugin bridge secret. Pure rule,
 * no database.
 */
import { describe, expect, it } from "bun:test";
import { readBridgeSecret } from "@modules/plugin-sdk-gateway/bridge-secret";
import {
  buildEntityScopeWhere,
  buildIntakeScopeWhere,
  buildIssueScopeWhere,
  buildUserScopeWhere,
  readWorkspaceSlug,
  WorkspaceSlugRequiredError,
} from "@utils/sdk-gateway-scope";

const SCOPE = { workspaceId: "ws-1", projectIds: ["p-1", "p-2"] };

describe("readWorkspaceSlug", () => {
  it("returns the given slug", () => {
    expect(readWorkspaceSlug({ workspace_slug: "quality" })).toBe("quality");
  });

  it("without a slug, rejects with 400", () => {
    expect(() => readWorkspaceSlug({})).toThrow(WorkspaceSlugRequiredError);
    expect(() => readWorkspaceSlug(undefined)).toThrow(WorkspaceSlugRequiredError);
    expect(() => readWorkspaceSlug({ workspace_slug: "  " })).toThrow(WorkspaceSlugRequiredError);
    expect(new WorkspaceSlugRequiredError().status).toBe(400);
  });
});

describe("scope filters", () => {
  it("issue: workspace + member's projects", () => {
    expect(buildIssueScopeWhere(SCOPE)).toEqual({ workspaceId: "ws-1", projectId: { in: ["p-1", "p-2"] } });
  });

  it("intake: workspace + member's projects", () => {
    expect(buildIntakeScopeWhere(SCOPE)).toEqual({ workspaceId: "ws-1", projectId: { in: ["p-1", "p-2"] } });
  });

  it("entity: only the workspace", () => {
    expect(buildEntityScopeWhere(SCOPE)).toEqual({ workspaceId: "ws-1" });
  });

  it("user: only active workspace members", () => {
    expect(buildUserScopeWhere(SCOPE)).toEqual({
      workspaceMembers: { some: { workspaceId: "ws-1", isActive: true, deletedAt: null } },
    });
  });
});

describe("readBridgeSecret", () => {
  it("reads PLUGIN_BRIDGE_SECRET", () => {
    expect(readBridgeSecret({ PLUGIN_BRIDGE_SECRET: "segredo" })).toBe("segredo");
  });

  it("without the variable, there is no secret (no default value)", () => {
    expect(readBridgeSecret({})).toBeNull();
    expect(readBridgeSecret({ PLUGIN_BRIDGE_SECRET: "   " })).toBeNull();
  });
});
