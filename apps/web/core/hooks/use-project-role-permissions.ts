/**
 * Permissions within a system (project), for whoever is logged in.
 *
 * Usage:
 *   const { canChangePriority, canMoveToState, isPermissionsLoading } = useProjectRolePermissions();
 *
 * Every decision comes from the action matrix (`GET /roles/me/`: role + per-person
 * exceptions), the same one api-ts checks; there is no per-role-level matrix in the
 * web. Taking part in the system (the link's `role`) is what restricts to the system.
 *
 * Stage transition uses the workspace roles configuration
 * (`GET /roles/` → `role.transitions`), the same `role_state_transitions` table
 * the backend applies in `canTransition()`.
 */
import { useParams } from "next/navigation";
import type { EUserProjectRoles } from "@plane/types";
import { useUserPermissions } from "@/hooks/store/user";
import { useMyWorkspaceActions, useWorkflowRole } from "@/hooks/use-workflow-role";

export function useProjectRolePermissions(projectId?: string) {
  const { workspaceSlug, projectId: routerProjectId } = useParams();
  const { getProjectRoleByWorkspaceSlugAndProjectId } = useUserPermissions();

  const resolvedProjectId = projectId ?? routerProjectId?.toString();
  const slug = workspaceSlug?.toString() ?? "";

  const role: EUserProjectRoles | undefined =
    slug && resolvedProjectId
      ? (getProjectRoleByWorkspaceSlugAndProjectId(slug, resolvedProjectId) as EUserProjectRoles | undefined)
      : undefined;

  // Configurable workspace role ("Roles and permissions" screen): only the
  // stage transitions come from it.
  const { workflowRole, isLoading: isRolesLoading } = useWorkflowRole(slug, role);
  const { can: canInWorkspace, isLoading: isMyActionsLoading } = useMyWorkspaceActions(slug);
  const isPermissionsLoading = isRolesLoading || isMyActionsLoading;

  const can = (action: string): boolean => !!role && canInWorkspace(action);

  const canMoveUnrestricted = can("state.unrestricted");

  /**
   * Checks a stage transition against `role.transitions`, exactly the
   * rows the backend consults in `canTransition()`.
   *
   * While the roles configuration has not arrived it returns `false`: the caller
   * must use `isPermissionsLoading` to disable the control instead of
   * receiving an invented answer.
   */
  const canMoveToState = (fromGroup: string, toGroup: string, fromName?: string, toName?: string): boolean => {
    if (!role || isPermissionsLoading) return false;
    if (fromName && toName && fromName === toName) return true; // no-op move
    // A role with no configured function in the workspace: the backend resolves to a role
    // without `id` and allows the transition; the frontend follows, instead of diverging.
    if (!workflowRole) return true;
    if (canMoveUnrestricted) return true;
    return workflowRole.transitions.some(
      (t) =>
        t.allowed &&
        t.from_group === fromGroup &&
        (t.from_state_name === null || !fromName || t.from_state_name === fromName) &&
        t.to_group === toGroup &&
        (t.to_state_name === null || !toName || t.to_state_name === toName)
    );
  };

  return {
    role,
    /** true while the workspace roles configuration has not arrived. */
    isPermissionsLoading,
    /** Any catalog action, within this system. */
    canDo: can,
    canMoveUnrestricted,
    canMoveToState,
    /** Change the priority (Manager and admin by default; others by grant). */
    canChangePriority: can("issue.priority"),
    canCreateIntake: can("intake.create"),
    canDeleteOthersComment: can("comment.delete.all"),
  };
}
