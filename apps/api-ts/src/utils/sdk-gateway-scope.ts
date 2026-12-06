/**
 * Scope of the data routes of the extension gateways (`/plugin-sdk` and `/widget-sdk`).
 *
 * Every data route requires `workspace_slug` and that the user be an active member of the
 * workspace. Tickets and triage are still bound to the projects the user
 * takes part in, the same visibility as the workspace ticket listing
 * (`GET /workspaces/:slug/issues/`). Without that, a plugin read data from any
 * workspace of the instance, just by omitting the slug or asking for a record by id.
 */
import { findMemberProjectIds, getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";

export interface ISdkGatewayScope {
  workspaceId: string;
  projectIds: string[];
}

export class WorkspaceSlugRequiredError extends Error {
  readonly status = 400;

  constructor() {
    super("Provide the workspace_slug.");
    this.name = new.target.name;
  }
}

export const readWorkspaceSlug = (query: unknown): string => {
  const slug = String((query as { workspace_slug?: unknown } | undefined)?.workspace_slug ?? "").trim();
  if (!slug) throw new WorkspaceSlugRequiredError();
  return slug;
};

/** Workspace of the slug + member check. Throws 404 (workspace) or 403 (not a member). */
export const requireMemberWorkspaceId = async (slug: string, userId: string): Promise<string> => {
  const ws = await getWorkspaceOrFail(slug);
  await requireWorkspaceMember(ws.id, userId);
  return ws.id;
};

/** For a data route: `workspace_slug` required, member, and the visible projects. */
export const requireSdkGatewayScope = async (query: unknown, userId: string): Promise<ISdkGatewayScope> => {
  const workspaceId = await requireMemberWorkspaceId(readWorkspaceSlug(query), userId);
  return { workspaceId, projectIds: await findMemberProjectIds(workspaceId, userId) };
};

/** For a route where the workspace is optional (permissions, instance config, proxy). */
export const resolveOptionalWorkspaceId = async (query: unknown, userId: string): Promise<string | null> => {
  const slug = String((query as { workspace_slug?: unknown } | undefined)?.workspace_slug ?? "").trim();
  if (!slug) return null;
  return requireMemberWorkspaceId(slug, userId);
};

export const buildIssueScopeWhere = (scope: ISdkGatewayScope) => ({
  workspaceId: scope.workspaceId,
  projectId: { in: scope.projectIds },
});

export const buildIntakeScopeWhere = buildIssueScopeWhere;

export const buildEntityScopeWhere = (scope: ISdkGatewayScope) => ({ workspaceId: scope.workspaceId });

export const buildUserScopeWhere = (scope: ISdkGatewayScope) => ({
  workspaceMembers: { some: { workspaceId: scope.workspaceId, isActive: true, deletedAt: null } },
});
