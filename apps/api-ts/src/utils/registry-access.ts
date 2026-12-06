// Control of who can upload extensions — plugins and widgets.
// Besides instance admins / superusers, whoever has the `extension.upload` action
// (IT by default) uploads WITHOUT needing approval (uploads become ACTIVE
// directly). Plugins/widgets are instance-global, so having the
// action in ANY active workspace is enough. It used to be the IT role number (12); the action
// respects the role configured on screen and the per-person exceptions (W44).
//
// The Settings > Plugins screen added a third path: whoever has the
// `plugin.manage` action in SOME active workspace also uploads. Without it the workspace
// admin would see the screen and get a 403 on the upload button.

import prisma from "@db";
import { hasWorkspaceAction, EProjectAction } from "@utils/permission-checks";

export interface MaybeAdminUser {
  id: string;
  isInstanceAdmin: boolean;
  isSuperuser: boolean;
}

/** True if the user has any of the actions in any active workspace they belong to. */
async function hasActionInAnyWorkspace(userId: string, actions: readonly EProjectAction[]): Promise<boolean> {
  try {
    const membros = await prisma.workspaceMember.findMany({
      where: { memberId: userId, isActive: true, deletedAt: null },
      select: { workspaceId: true },
    });
    const permitidos = await Promise.all(
      membros.flatMap((m) => actions.map((action) => hasWorkspaceAction(m.workspaceId, userId, action)))
    );
    return permitidos.some(Boolean);
  } catch {
    return false;
  }
}

/** True if the user has `plugin.manage` in any workspace they belong to. */
export const canManagePlugins = (userId: string): Promise<boolean> =>
  hasActionInAnyWorkspace(userId, [EProjectAction.PLUGIN_MANAGE]);

/** True if the user can upload extensions (instance admin, superuser, `extension.upload` or `plugin.manage`). */
export async function isUploader(user: MaybeAdminUser): Promise<boolean> {
  if (user.isInstanceAdmin || user.isSuperuser) return true;
  return hasActionInAnyWorkspace(user.id, [EProjectAction.EXTENSION_UPLOAD, EProjectAction.PLUGIN_MANAGE]);
}

export async function requireUploader(user: MaybeAdminUser, set: { status?: number | string }): Promise<void> {
  if (!(await isUploader(user))) {
    set.status = 403;
    throw Object.assign(new Error("You do not have permission to upload extensions. Ask whoever administers the workspace."), {
      status: 403,
    });
  }
}
