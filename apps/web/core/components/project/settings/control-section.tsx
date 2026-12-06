/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "react-router";
// plane imports
import { PROJECT_TRACKER_ELEMENTS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
// components
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// local imports
import { ArchiveRestoreProjectModal } from "../archive-restore-modal";
import { DeleteProjectModal } from "../delete-project-modal";

type Props = {
  projectId: string;
};

export const GeneralProjectSettingsControlSection = observer(function GeneralProjectSettingsControlSection(
  props: Props
) {
  const { projectId } = props;
  // states
  const [selectProject, setSelectedProject] = useState<string | null>(null);
  const [archiveProject, setArchiveProject] = useState<boolean>(false);
  // params
  const { workspaceSlug } = useParams();
  // store hooks
  const { currentProjectDetails } = useProject();
  const { canInProject } = useMyWorkspaceActions(workspaceSlug);
  // translation
  const { t } = useTranslation();
  // Deleting the system has its own action; archiving is left to whoever configures the system (the page already requires it).
  const canDeleteProject = canInProject("project.delete", projectId);

  if (!currentProjectDetails) return null;

  return (
    <div className="mt-10">
      {workspaceSlug && (
        <ArchiveRestoreProjectModal
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          isOpen={archiveProject}
          onClose={() => setArchiveProject(false)}
          archive
        />
      )}
      <DeleteProjectModal
        project={currentProjectDetails}
        isOpen={Boolean(selectProject)}
        onClose={() => setSelectedProject(null)}
      />
      <div className="rounded-lg border border-subtle bg-layer-2">
        {/* Project Selector */}
        <SettingsBoxedControlItem
          className={canDeleteProject ? "rounded-b-none border-0 border-b" : "border-0"}
          title={t("archive")}
          description="Archiving a project will remove it from the side navigation, although you can still access it from the projects page. You can restore or delete the project whenever you want."
          control={
            <Button variant="secondary" onClick={() => setArchiveProject(true)}>
              {t("archive")}
            </Button>
          }
        />
        {/* Format Selector */}
        {canDeleteProject && (
          <SettingsBoxedControlItem
            className="rounded-t-none border-0"
            title={t("delete")}
            description="When you delete a project, all data and resources inside it will be permanently removed and cannot be recovered."
            control={
              <Button
                variant="error-outline"
                onClick={() => setSelectedProject(currentProjectDetails.id ?? null)}
                data-ph-element={PROJECT_TRACKER_ELEMENTS.DELETE_PROJECT_BUTTON}
              >
                {t("delete")}
              </Button>
            }
          />
        )}
      </div>
    </div>
  );
});
