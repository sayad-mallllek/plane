/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Who can manage extensions (plugins/widgets) in the UI: instance admin, or
// whoever has `extension.upload` or `plugin.manage` in some workspace they take part in.
// The extensions screens live under /settings/ (no workspace in the route), and the backend
// (utils/registry-access.ts) accepts the action in ANY workspace: hence the matrix
// of all the person's workspaces. Use inside `observer` components (reads mobx).

import useSWR from "swr";
import { isExtensionManager } from "@/hooks/extensions-access";
import { useUserPermissions } from "@/hooks/store/user";
import { useWorkspace } from "@/hooks/store/use-workspace";
import userService from "@/services/user.service";

const SWR_ONCE = { revalidateOnFocus: false, shouldRetryOnError: false } as const;

export function useCanManageExtensions(): boolean {
  const { fetchMyWorkspaceActions } = useUserPermissions();
  const { workspaces } = useWorkspace();
  const slugs = Object.values(workspaces ?? {}).map((workspace) => workspace.slug);

  const { data: adminStatus } = useSWR(
    "CURRENT_USER_INSTANCE_ADMIN_STATUS",
    () => userService.currentUserInstanceAdminStatus(),
    SWR_ONCE
  );
  const { data: workspacesActions } = useSWR(
    slugs.length > 0 ? `EXTENSIONS_ACCESS_ACTIONS_${slugs.join(",")}` : null,
    () => Promise.all(slugs.map((slug) => fetchMyWorkspaceActions(slug))),
    SWR_ONCE
  );

  return isExtensionManager(!!adminStatus?.is_instance_admin, workspacesActions ?? []);
}
