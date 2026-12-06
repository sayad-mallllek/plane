// Runtime permission checks (v2 model). Reads the live configuration:
// WorkflowRole (role), RoleStateTransition (stages) and the per-person exceptions
// of workspace_members. EVERY "can this person do X?" question goes through here; the
// action catalog lives in utils/permissions.ts. See .claude/permissoes-v2.md.
import prisma from "@db";
import {
  DEFAULT_TRANSITIONS,
  EProjectAction,
  applyMemberOverrides,
  canOwnOrAll,
  defaultRoleForLevel,
  isTransitionAllowed,
  roleCan,
  type EffectiveRole,
  type EtapaDaTransicao,
  type TransitionRule,
} from "@utils/permissions";
import {getProjectOrFail, requireWorkspaceMember} from "@utils/workspace";

export {roleCan, EProjectAction};
export type {EffectiveRole};

/**
 * Resolve the effective configurable role for a member. Prefers the explicit
 * workflowRole, then a seeded system role matching the legacy `role` Int level,
 * and finally an in-memory default so enforcement works before roles are seeded.
 */
export async function resolveRole(workspaceId: string, roleIntOrLevel: number, workflowRoleId?: string | null): Promise<EffectiveRole> {
  if (workflowRoleId) {
    const r = await prisma.workflowRole.findFirst({where: {id: workflowRoleId, deletedAt: null}});
    if (r) return {id: r.id, key: r.key, level: r.level, permissions: (r.permissions as string[]) ?? []};
  }
  const byLevel = await prisma.workflowRole.findFirst({where: {workspaceId, level: roleIntOrLevel, deletedAt: null}});
  if (byLevel) return {id: byLevel.id, key: byLevel.key, level: byLevel.level, permissions: (byLevel.permissions as string[]) ?? []};
  const def = defaultRoleForLevel(roleIntOrLevel);
  return {id: null, key: def.key, level: def.level, permissions: def.permissions};
}

type MemberLike = {memberId: string; role: number; workflowRoleId?: string | null};

const DENIED = {status: 403, message: "Your role does not allow this action."};

const denyAction = (): never => {
  throw DENIED;
};

/** Per-person exceptions: they live on the WORKSPACE membership and apply to all of its systems. */
async function readOverrides(workspaceId: string, memberId: string): Promise<{granted: unknown; revoked: unknown}> {
  const wm = await prisma.workspaceMember.findFirst({
    where: {workspaceId, memberId, isActive: true, deletedAt: null},
    select: {grantedActions: true, revokedActions: true},
  });
  return {granted: wm?.grantedActions ?? [], revoked: wm?.revokedActions ?? []};
}

/**
 * Effective role of a membership (to the workspace or to the system): the
 * configurable role, with the person's grants and denials applied on top.
 */
export async function resolveMemberRole(workspaceId: string, member: MemberLike): Promise<EffectiveRole> {
  const role = await resolveRole(workspaceId, member.role, member.workflowRoleId);
  const overrides = await readOverrides(workspaceId, member.memberId);
  return {...role, permissions: applyMemberOverrides(role.permissions, overrides)};
}

export async function resolveProjectMember(workspaceId: string, projectId: string, userId: string) {
  const {project, member} = await getProjectOrFail(workspaceId, projectId, userId);
  const role = await resolveMemberRole(workspaceId, member as MemberLike);
  return {project, member, role};
}

/**
 * Membership + action guard for every project-scoped mutation.
 *
 * The backend is the source of truth: UI gates are a convenience, so any route
 * that changes project data must go through here (or an equivalent explicit
 * check). Throws 403 when the caller is not a project member or when the
 * effective (configurable) role lacks `action`.
 */
export async function requireProjectAction(
  workspaceId: string,
  projectId: string,
  userId: string,
  action: EProjectAction,
): Promise<{project: any; member: any; role: EffectiveRole}> {
  const resolved = await resolveProjectMember(workspaceId, projectId, userId);
  if (!roleCan(resolved.role, action)) denyAction();
  return resolved;
}

/**
 * Variant of `requireProjectAction` for when more than one permission works.
 *
 * "Who can open a ticket" is not a single permission in this fork: Service opens
 * through triage (`intake.create`) and the other roles open the item directly
 * (`issue.create`). Requiring just one of them would leave out precisely half
 * of those who write tickets.
 */
export async function requireProjectAnyAction(
  workspaceId: string,
  projectId: string,
  userId: string,
  actions: EProjectAction[],
): Promise<{project: any; member: any; role: EffectiveRole}> {
  const resolved = await resolveProjectMember(workspaceId, projectId, userId);
  if (!actions.some((action) => roleCan(resolved.role, action))) denyAction();
  return resolved;
}

/**
 * Guard for mutating a single record the caller may only own (comments,
 * attachments, work items). Passes when the role holds `allAction`, or holds
 * `ownAction` and is the record's author.
 */
export async function requireOwnOrAll(
  workspaceId: string,
  projectId: string,
  userId: string,
  ownerId: string | null | undefined,
  ownAction: EProjectAction,
  allAction: EProjectAction,
): Promise<{project: any; member: any; role: EffectiveRole}> {
  const resolved = await resolveProjectMember(workspaceId, projectId, userId);
  if (canOwnOrAll(resolved.role, !!ownerId && ownerId === userId, ownAction, allAction)) return resolved;
  return denyAction();
}

/** Guard of an action on an already resolved role (e.g. priority inside the PATCH). */
export function requireRoleAction(role: EffectiveRole, action: EProjectAction): void {
  if (!roleCan(role, action)) denyAction();
}

/**
 * Live transition rules of the role. A workspace without the roles
 * stored fell into a `return true`: NO transition was blocked there. The rule
 * applies the same, only read from the code's default matrix instead of the database.
 */
export async function readTransitionRules(role: EffectiveRole): Promise<TransitionRule[]> {
  if (!role.id) return DEFAULT_TRANSITIONS[role.key] ?? [];
  const linhas = await prisma.roleStateTransition.findMany({where: {roleId: role.id, allowed: true}});
  return linhas.map((r) => ({fromGroup: r.fromGroup, fromStateName: r.fromStateName, toGroup: r.toGroup, toStateName: r.toStateName}));
}

/** Whether a role may move an issue between two states. */
export async function canTransition(role: EffectiveRole, from: EtapaDaTransicao, to: EtapaDaTransicao): Promise<boolean> {
  if (roleCan(role, EProjectAction.STATE_MOVE_UNRESTRICTED)) return true;
  return isTransitionAllowed(role, await readTransitionRules(role), from, to);
}

/**
 * Effective role of the person in the WORKSPACE, or `null` when they are not an
 * active member of it.
 */
export async function resolveWorkspaceRole(workspaceId: string, userId: string): Promise<EffectiveRole | null> {
  const member = await prisma.workspaceMember.findFirst({
    where: {workspaceId, memberId: userId, isActive: true, deletedAt: null},
  });
  if (!member) return null;
  const role = await resolveRole(workspaceId, member.role, member.workflowRoleId);
  const permissions = applyMemberOverrides(role.permissions, {granted: member.grantedActions, revoked: member.revokedActions});
  return {...role, permissions};
}

/**
 * Action guard for WORKSPACE routes, with no project in the path.
 *
 * `requireProjectAction` does not work for them, and falling back to the level (>= 15) would be worse
 * still: in this fork Service is 6, Quality 8 and IT 12. The level cutoff
 * would block precisely those who operate. What separates is the permission.
 */
export async function requireWorkspaceAction(
  workspaceId: string,
  userId: string,
  action: EProjectAction,
): Promise<EffectiveRole> {
  await requireWorkspaceMember(workspaceId, userId);
  const role = await resolveWorkspaceRole(workspaceId, userId);
  if (!role || !roleCan(role, action)) return denyAction();
  return role;
}

/**
 * Workspace guard that accepts ANY of the actions. E.g.: the
 * after-service follow-up queue belongs to whoever records and also to whoever only verifies.
 */
export async function requireWorkspaceAnyAction(
  workspaceId: string,
  userId: string,
  actions: EProjectAction[],
): Promise<EffectiveRole> {
  await requireWorkspaceMember(workspaceId, userId);
  const role = await resolveWorkspaceRole(workspaceId, userId);
  if (!role || !actions.some((action) => roleCan(role, action))) return denyAction();
  return role;
}

/** Version that does not throw: for deciding what to SHOW (e.g. other people's pages). */
export async function hasWorkspaceAction(workspaceId: string, userId: string, action: EProjectAction): Promise<boolean> {
  const role = await resolveWorkspaceRole(workspaceId, userId);
  return !!role && roleCan(role, action);
}

/** What the person can do in the workspace: role, effective permissions and their exceptions. */
export async function listMemberActions(workspaceId: string, userId: string) {
  const member = await requireWorkspaceMember(workspaceId, userId);
  const role = await resolveRole(workspaceId, member.role, member.workflowRoleId);
  const overrides = {granted: member.grantedActions, revoked: member.revokedActions};
  return {
    role,
    permissions: applyMemberOverrides(role.permissions, overrides),
    granted: applyMemberOverrides([], {granted: overrides.granted, revoked: []}),
    revoked: applyMemberOverrides([], {granted: overrides.revoked, revoked: []}),
  };
}
