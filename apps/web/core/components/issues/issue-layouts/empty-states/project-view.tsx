/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// components
import { EmptyStateDetailed } from "@plane/propel/empty-state";
import { EIssuesStoreType } from "@plane/types";
// hooks
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";

export const ProjectViewEmptyState = observer(function ProjectViewEmptyState() {
  // router
  const { workspaceSlug, projectId } = useParams();
  // store hooks
  const { toggleCreateIssueModal } = useCommandPalette();
  const { canInProject } = useMyWorkspaceActions(workspaceSlug?.toString());

  // auth
  const isCreatingIssueAllowed = canInProject("issue.create", projectId?.toString());

  return (
    // TODO: Add translation
    <EmptyStateDetailed
      assetKey="work-item"
      title="The view's tickets will appear here"
      description="Tickets help you track individual pieces of work. With them, follow what is happening, who is working, and what has been completed."
      actions={[
        {
          label: "New ticket",
          onClick: () => {
            toggleCreateIssueModal(true, EIssuesStoreType.PROJECT_VIEW);
          },
          disabled: !isCreatingIssueAllowed,
          variant: "primary",
        },
      ]}
    />
  );
});
