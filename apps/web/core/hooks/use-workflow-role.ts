/**
 * Hooks for the workspace's configurable roles (workflow roles).
 *
 * `GET /api/v1/workspaces/:slug/roles/` is the single source of truth for
 * permissions and stage transitions: the same records the backend reads in
 * `resolveRole` / `canTransition`. There is no static matrix mirrored in the
 * frontend: until the configuration arrives, the hooks report `isLoading`
 * so the UI disables the control instead of guessing an answer.
 *
 * Visibility per role no longer exists: whoever takes part in the project sees all
 * tickets, at any stage.
 */
import useSWR from "swr";
import { useUserPermissions } from "@/hooks/store/user";
import { isActionAllowed } from "@/lib/permissoes/acao-efetiva";
import rolesService, { type TMyActions, type TRoleAction, type TWorkflowRole } from "@/services/roles.service";

export type TWorkspaceWorkflowRoles = {
  roles: TWorkflowRole[] | undefined;
  isLoading: boolean;
};

export type TResolvedWorkflowRole = {
  workflowRole: TWorkflowRole | undefined;
  isLoading: boolean;
};

export function useWorkspaceWorkflowRoles(workspaceSlug?: string): TWorkspaceWorkflowRoles {
  const { data, isLoading } = useSWR(
    workspaceSlug ? `WORKSPACE_WORKFLOW_ROLES_${workspaceSlug}` : null,
    workspaceSlug ? () => rolesService.list(workspaceSlug) : null,
    { revalidateOnFocus: false, revalidateIfStale: false, errorRetryCount: 2 }
  );
  return { roles: data, isLoading };
}

/** The user's effective configurable role in the workspace (matched by level, like the backend). */
export function useWorkflowRole(workspaceSlug?: string, roleLevel?: number): TResolvedWorkflowRole {
  const { roles, isLoading } = useWorkspaceWorkflowRoles(workspaceSlug);
  if (!roles || roleLevel === undefined) return { workflowRole: undefined, isLoading };
  return { workflowRole: roles.find((r) => r.level === roleLevel), isLoading };
}

const SWR_ONCE = { revalidateOnFocus: false, revalidateIfStale: false, errorRetryCount: 2 } as const;

/** Backend action catalog (key, label, group, scope), in screen order. */
export function useRoleActionCatalog(workspaceSlug?: string) {
  const { data, isLoading, error, mutate } = useSWR<TRoleAction[]>(
    workspaceSlug ? `WORKSPACE_ROLE_ACTIONS_${workspaceSlug}` : null,
    workspaceSlug ? () => rolesService.actions(workspaceSlug) : null,
    SWR_ONCE
  );
  return { data, isLoading, error, refetch: mutate };
}

/**
 * What the logged-in person can do (role + per-person exceptions), the same
 * matrix api-ts checks. It is the ONLY source of screen decisions: no
 * fixed list of role levels.
 *
 * - `can(acao)`: action in the workspace. It also works for a system action: the
 *   person's role is the workspace one in every system.
 * - `canInProject(acao, projectId)`: the action and taking part in the system.
 *
 * The response lives in the permissions store (`fetchMyWorkspaceActions`), so that
 * other stores (pages) read the same matrix.
 */
export function useMyWorkspaceActions(workspaceSlug?: string) {
  const { fetchMyWorkspaceActions, canDoInProject } = useUserPermissions();
  const { data, isLoading, error, mutate } = useSWR<TMyActions | undefined>(
    workspaceSlug ? `WORKSPACE_MY_ACTIONS_${workspaceSlug}` : null,
    workspaceSlug ? () => fetchMyWorkspaceActions(workspaceSlug) : null,
    SWR_ONCE
  );
  const can = (action: string): boolean => !!data && isActionAllowed(action, data.permissions, undefined);
  const canInProject = (action: string, projectId: string | undefined): boolean =>
    can(action) && canDoInProject(action, workspaceSlug, projectId);
  return { data, isLoading, error, refetch: mutate, can, canInProject };
}
