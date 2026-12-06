/**
 * Who manages extensions (instance plugins and widgets): the instance admin,
 * or whoever has `extension.upload` or `plugin.manage` in ANY workspace they
 * take part in. Mirrors `isUploader` in apps/api-ts/src/utils/registry-access.ts.
 */
import { isActionAllowed } from "@/lib/permissoes/acao-efetiva";

const EXTENSION_ACTIONS = ["extension.upload", "plugin.manage"] as const;

type TWorkspaceActions = { permissions: readonly string[] } | undefined;

const hasExtensionAction = (actions: TWorkspaceActions): boolean =>
  !!actions && EXTENSION_ACTIONS.some((action) => isActionAllowed(action, actions.permissions, undefined));

export const isExtensionManager = (
  isInstanceAdmin: boolean,
  workspacesActions: readonly TWorkspaceActions[]
): boolean => isInstanceAdmin || workspacesActions.some(hasExtensionAction);
