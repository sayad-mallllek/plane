/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Configuration of the requirements-gathering AI — per workspace.
 *
 * The screen only sets the scene: it checks that whoever arrived is an admin, reads the
 * configuration and hands it to the form. The one who knows the rules between the options
 * is the form; the one who knows the data format is the service.
 */

"use client";

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import { useTranslation } from "@plane/i18n";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { AvisoServicoDesligado } from "@/components/workspace/settings/ia-requisitos/aviso-servico-desligado";
import { FormularioIaRequisitos } from "@/components/workspace/settings/ia-requisitos/formulario";
// hooks
import { useConfiguracaoDeIa } from "@/hooks/use-configuracao-de-ia";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// local imports
import { IaRequisitosWorkspaceSettingsHeader } from "./header";

function IaRequisitosSettingsPage() {
  const { workspaceSlug } = useParams();
  const { workspaceUserInfo } = useUserPermissions();
  const { can, isLoading: isLoadingActions } = useMyWorkspaceActions(workspaceSlug?.toString());
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();

  const canManageWorkspaceSettings = can("workspace.settings");

  // The same hook the ghost text and the analysis use: a single read, and what
  // is saved here already reaches the ticket screens without reloading the page.
  const { data, configuracao, iaDisponivel, isLoading, error, salvar } = useConfiguracaoDeIa(
    workspaceSlug?.toString()
  );

  const titulo = t("workspace_settings.settings.ia_requisitos.title");
  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - ${titulo}` : undefined;

  if (workspaceUserInfo && !isLoadingActions && !canManageWorkspaceSettings) return <NotAuthorizedView section="settings" className="h-auto" />;

  return (
    <SettingsContentWrapper header={<IaRequisitosWorkspaceSettingsHeader />} hugging>
      <PageHead title={pageTitle} />
      <SettingsHeading
        title={titulo}
        description="The AI reads the ticket as it is being written and helps whoever opens it arrive at a complete request: it suggests the continuation of the text while typing and, on save, checks the ticket against the requirements-gathering checklist. These options apply to the whole workspace."
      />

      <div className="flex max-w-2xl flex-col gap-5">
        {iaDisponivel === false && <AvisoServicoDesligado />}

        {isLoading && <div className="py-6 text-sm text-secondary">Loading…</div>}

        {!isLoading && !data && (
          <div className="py-6 text-sm text-secondary">
            Could not load the requirements AI configuration.
            {(error as { detail?: string } | undefined)?.detail ? ` ${(error as { detail: string }).detail}` : ""}
          </div>
        )}

        {!isLoading && data && <FormularioIaRequisitos configuracao={configuracao} onSalvar={salvar} />}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(IaRequisitosSettingsPage);
