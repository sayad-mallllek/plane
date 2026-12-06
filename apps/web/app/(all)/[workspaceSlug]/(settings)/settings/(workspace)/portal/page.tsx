/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Input } from "@plane/ui";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { PageHead } from "@/components/core/page-title";
import { PortalContaModal } from "@/components/portal/contas/portal-conta-modal";
import {
  filterContas,
  readUltimoAcesso,
  type TPortalConta,
  type TSituacaoDaConta,
} from "@/components/portal/contas/portal-conta-rules";
import { PortalSenhaModal } from "@/components/portal/contas/portal-senha-modal";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { usePortalContas } from "@/hooks/use-portal-contas";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// services
import portalContasService from "@/services/portal-contas.service";
// local imports
import { PortalWorkspaceSettingsHeader } from "./header";

const SITUACOES: { value: TSituacaoDaConta; label: string }[] = [
  { value: "ativas", label: "Active" },
  { value: "inativas", label: "Inactive" },
  { value: "todas", label: "All" },
];

function PortalSettingsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { t } = useTranslation();
  const { currentWorkspace } = useWorkspace();
  const { getProjectById } = useProject();
  const { can, isLoading: carregandoAcoes } = useMyWorkspaceActions(slug);
  const podeGerenciar = can("portal.manage");
  const { contas, emailLigado, isLoading, refetch } = usePortalContas(slug, podeGerenciar);

  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<TSituacaoDaConta>("ativas");
  const [editando, setEditando] = useState<TPortalConta | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [redefinindo, setRedefinindo] = useState<TPortalConta | null>(null);

  const visiveis = useMemo(() => filterContas(contas, busca, situacao), [contas, busca, situacao]);

  if (!carregandoAcoes && !podeGerenciar) return <NotAuthorizedView section="settings" className="h-auto" />;

  const openForm = (conta: TPortalConta | null) => {
    setEditando(conta);
    setFormAberto(true);
  };

  const toggleAtiva = async (conta: TPortalConta) => {
    try {
      await portalContasService.update(slug, conta.id, { is_active: !conta.is_active });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Saved",
        message: conta.is_active ? "Account deactivated." : "Account reactivated.",
      });
      await refetch();
    } catch (error) {
      const message = (error as { detail?: string })?.detail ?? "Could not change the account.";
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message });
    }
  };

  const nomesDosSistemas = (conta: TPortalConta) =>
    conta.project_ids
      .map((id) => getProjectById(id)?.name)
      .filter(Boolean)
      .join(", ") || "None";

  const title = t("workspace_settings.settings.portal.title");

  return (
    <SettingsContentWrapper header={<PortalWorkspaceSettingsHeader />} hugging>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - ${title}` : undefined} />
      <SettingsHeading
        title={title}
        description="Accounts of people who open and follow requests through the customer portal."
        control={
          <Button variant="primary" size="sm" onClick={() => openForm(null)}>
            New account
          </Button>
        }
      />

      <div className="flex flex-wrap items-end gap-3 py-3">
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Search by name, email or entity"
          className="w-72"
        />
        <SelectPesquisavel value={situacao} onChange={setSituacao} opcoes={SITUACOES} className="w-40" />
      </div>

      {isLoading ? (
        <div className="py-6 text-13 text-secondary">Loading…</div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-subtle">
          <table className="w-full text-13">
            <thead className="bg-surface-2 text-left text-12 text-secondary">
              <tr>
                <th className="px-3 py-2 font-medium">Account</th>
                <th className="px-3 py-2 font-medium">Entity</th>
                <th className="px-3 py-2 font-medium">Systems</th>
                <th className="px-3 py-2 font-medium">Last access</th>
                <th className="px-3 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-secondary">
                    No accounts found.
                  </td>
                </tr>
              )}
              {visiveis.map((conta) => (
                <tr key={conta.id} className="border-t border-subtle">
                  <td className="px-3 py-2">
                    <div className="font-medium text-primary">
                      {conta.name}
                      {!conta.is_active && <span className="ml-2 text-11 text-tertiary">(inactive)</span>}
                    </div>
                    <div className="text-12 text-secondary">{conta.email}</div>
                  </td>
                  <td className="px-3 py-2 text-secondary">{conta.entity?.name ?? "None"}</td>
                  <td className="px-3 py-2 text-secondary">{nomesDosSistemas(conta)}</td>
                  <td className="px-3 py-2 text-secondary">{readUltimoAcesso(conta.last_login_at)}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <Button variant="secondary" size="sm" onClick={() => openForm(conta)}>
                        Edit
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setRedefinindo(conta)}>
                        Reset password
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => toggleAtiva(conta)}>
                        {conta.is_active ? "Deactivate" : "Reactivate"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PortalContaModal
        workspaceSlug={slug}
        conta={editando}
        open={formAberto}
        onClose={() => setFormAberto(false)}
        onSaved={() => void refetch()}
      />
      <PortalSenhaModal
        workspaceSlug={slug}
        conta={redefinindo}
        emailLigado={emailLigado}
        onClose={() => setRedefinindo(null)}
      />
    </SettingsContentWrapper>
  );
}

export default observer(PortalSettingsPage);
