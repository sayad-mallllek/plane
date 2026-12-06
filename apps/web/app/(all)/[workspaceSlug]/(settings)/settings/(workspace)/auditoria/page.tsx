/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
// plane imports
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { CustomSelect, Input } from "@plane/ui";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { caminhoDoRegistro, rotuloDoRegistro } from "@/components/audit/registro";
import { AuditLogsPrintDocument, usePrint, type TLinhaDaAuditoria } from "@/components/print";
// hooks
import { useAuditLogs, useAuditLogsParaImpressao, useAuditRecorder } from "@/hooks/use-audit-logs";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// services
import { auditService, type TAuditFilters, type TAuditLog } from "@/services/audit.service";
// local imports
import { AuditoriaWorkspaceSettingsHeader } from "./header";

/**
 * Select field for the audit trail filters.
 *
 * Uses the design system `CustomSelect` instead of the native `<select>`: the native one
 * does not inherit the theme, and in dark mode the menu opened with a white background and white
 * text, practically unreadable.
 */
function FiltroSelect(props: {
  id: string;
  rotulo: string;
  valor: string;
  rotuloVazio: string;
  opcoes: Record<string, string>;
  onChange: (valor: string) => void;
}) {
  const { id, rotulo, valor, rotuloVazio, opcoes, onChange } = props;
  return (
    <div className="flex flex-col gap-1">
      <label className="text-13 font-medium text-secondary" htmlFor={id}>
        {rotulo}
      </label>
      <CustomSelect
        value={valor}
        onChange={onChange}
        label={<span className="truncate">{opcoes[valor] ?? rotuloVazio}</span>}
        buttonClassName="h-8 w-52 rounded-md border border-subtle bg-surface-1 px-2 text-13 text-primary"
        maxHeight="lg"
        input
      >
        <CustomSelect.Option value="">{rotuloVazio}</CustomSelect.Option>
        {Object.entries(opcoes).map(([value, label]) => (
          <CustomSelect.Option key={value} value={value}>
            {label}
          </CustomSelect.Option>
        ))}
      </CustomSelect>
    </div>
  );
}

/** Labels for the closed vocabulary of the audit trail. */
const ACTION_LABELS: Record<string, string> = {
  view: "Viewed",
  list: "Listed",
  create: "Created",
  update: "Updated",
  delete: "Deleted",
  print: "Printed",
  export: "Exported",
  download: "Downloaded",
  comment: "Commented",
  state_change: "Changed the state",
  assign: "Assigned",
  close: "Closed",
  reopen: "Reopened",
  login: "Logged in",
  login_failed: "Login failed",
  logout: "Logged out",
  permission_change: "Changed permission",
  freeze: "Froze",
  unfreeze: "Unfroze",
  password_change: "Changed the password",
  password_reset_request: "Requested a new password",
  send: "Sent",
};

const ENTITY_LABELS: Record<string, string> = {
  issue: "Ticket",
  intake: "Request",
  comment: "Comment",
  attachment: "Attachment",
  project: "Project",
  workspace: "Workspace",
  member: "Member",
  user: "User",
  entity: "Entity",
  entity_contact: "Contact",
  entity_contact_type: "Contact type",
  technical_visit: "Technical visit",
  page: "Page",
  cycle: "Cycle",
  module: "Module",
  report: "Report",
  chat_session: "Conversation",
  chat_attendant: "Agent",
  chat_disparo: "Bulk messaging",
  audit_log: "Audit trail",
  panel_key: "Panel key",
  ouvidoria: "Ombudsman",
  curriculo: "Résumé",
};

const PAGE_SIZE = 50;

function formatDateTime(value: string): string {
  const date = new Date(value);
  return isNaN(date.getTime()) ? value : date.toLocaleString("en-US");
}

const formatDia = (data: string) => data.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

function summarizeChanges(changes: Record<string, unknown>): string {
  const entries = Object.entries(changes ?? {});
  if (entries.length === 0) return "—";
  return entries
    .map(([field, value]) => {
      const change = value as { de?: unknown; para?: unknown };
      if (change && typeof change === "object" && "para" in change) {
        return `${field}: ${String(change.de ?? "—")} → ${String(change.para ?? "—")}`;
      }
      return `${field}: ${String(value)}`;
    })
    .join("; ");
}

// The email filter is local: the trail stores the actor's email, and filtering on the
// client avoids one more database index for a one-off use case.
function filterPorEmail(logs: TAuditLog[], email: string): TAuditLog[] {
  const term = email.trim().toLowerCase();
  if (!term) return logs;
  return logs.filter((log) => (log.actor_email ?? "").toLowerCase().includes(term));
}

const tituloDoTipo = (log: TAuditLog) => ENTITY_LABELS[log.entity] ?? log.entity;

/**
 * "Record" column: the label opens the record in another tab, so the administrator
 * can check it without losing the trail filters. Hovering shows the full id.
 */
function RegistroDaLinha({ log }: { log: TAuditLog }) {
  const rotulo = rotuloDoRegistro(log, tituloDoTipo(log));
  const caminho = caminhoDoRegistro(log);

  if (!caminho) return <span title={log.entity_id}>{rotulo}</span>;

  return (
    <a
      href={caminho}
      target="_blank"
      rel="noreferrer"
      title={log.entity_id}
      className="text-accent-primary hover:underline"
    >
      {rotulo}
    </a>
  );
}

function toLinhaDaAuditoria(log: TAuditLog): TLinhaDaAuditoria {
  return {
    id: log.id,
    quando: formatDateTime(log.created_at),
    usuario: log.actor_email ?? "—",
    ip: log.actor_ip ?? "—",
    acao: ACTION_LABELS[log.action] ?? log.action,
    registro: rotuloDoRegistro(log, tituloDoTipo(log)),
    alteracoes: summarizeChanges(log.changes),
  };
}

function AuditoriaSettingsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString();
  const { workspaceUserInfo } = useUserPermissions();
  const { can, isLoading: isLoadingActions } = useMyWorkspaceActions(slug);
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();

  const [action, setAction] = useState("");
  const [entity, setEntity] = useState("");
  const [actorEmail, setActorEmail] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(0);

  const canViewAudit = can("audit.view");

  const filters: TAuditFilters = useMemo(
    () => ({
      action: action || undefined,
      entity: entity || undefined,
      date_from: dateFrom ? new Date(dateFrom).toISOString() : undefined,
      date_to: dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : undefined,
      cursor: `${PAGE_SIZE}:${page}:0`,
    }),
    [action, entity, dateFrom, dateTo, page]
  );

  const { logs, totalCount, hasNextPage, isLoading } = useAuditLogs(slug, filters, { enabled: canViewAudit });

  const visibleLogs = useMemo(() => filterPorEmail(logs, actorEmail), [logs, actorEmail]);

  // Printing: fetches at once the records for the current filters (not just the page
  // on screen) and prints. Printing the trail is also recorded in the trail itself.
  const [linhasDaImpressao, setLinhasDaImpressao] = useState<TLinhaDaAuditoria[]>([]);
  const [imprimindo, setImprimindo] = useState(false);
  const loadParaImpressao = useAuditLogsParaImpressao(slug);
  const recordAudit = useAuditRecorder(slug);
  const { print } = usePrint();
  const tituloDaImpressao = actorEmail.trim() ? `Audit of ${actorEmail.trim()}` : "Audit";

  const imprimir = async () => {
    setImprimindo(true);
    const registros = filterPorEmail(await loadParaImpressao({ ...filters, cursor: undefined }), actorEmail);
    setLinhasDaImpressao(registros.map(toLinhaDaAuditoria));
    setImprimindo(false);
    if (currentWorkspace?.id) {
      recordAudit("print", "audit_log", currentWorkspace.id, {
        usuario: actorEmail.trim() || null,
        total: registros.length,
      });
    }
    window.setTimeout(() => print({ documentTitle: tituloDaImpressao }), 0);
  };

  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - Audit` : undefined;

  if (workspaceUserInfo && !isLoadingActions && !canViewAudit)
    return <NotAuthorizedView section="settings" className="h-auto" />;

  const resetFilters = () => {
    setAction("");
    setEntity("");
    setActorEmail("");
    setDateFrom("");
    setDateTo("");
    setPage(0);
  };

  return (
    <SettingsContentWrapper header={<AuditoriaWorkspaceSettingsHeader />} hugging>
      <PageHead title={pageTitle} />
      <SettingsHeading
        title={t("workspace_settings.settings.auditoria.title")}
        description="Record of who accessed, changed, printed or exported data in this workspace. Required by LGPD (Brazil's data protection law) to demonstrate the handling of personal data."
      />

      <div className="flex flex-col gap-4 py-2">
        <div className="flex flex-wrap items-end gap-3">
          <FiltroSelect
            id="audit-action"
            rotulo="Action"
            valor={action}
            rotuloVazio="All"
            opcoes={ACTION_LABELS}
            onChange={(v) => {
              setAction(v);
              setPage(0);
            }}
          />

          <FiltroSelect
            id="audit-entity"
            rotulo="Record type"
            valor={entity}
            rotuloVazio="All"
            opcoes={ENTITY_LABELS}
            onChange={(v) => {
              setEntity(v);
              setPage(0);
            }}
          />

          <div className="flex flex-col gap-1">
            <label className="text-13 font-medium text-secondary" htmlFor="audit-actor">
              User email
            </label>
            <Input
              id="audit-actor"
              type="text"
              value={actorEmail}
              onChange={(e) => setActorEmail(e.target.value)}
              placeholder="john@company.com"
              className="h-8 w-56"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-13 font-medium text-secondary" htmlFor="audit-from">
              From
            </label>
            <Input
              id="audit-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(0);
              }}
              className="h-8 w-40"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-13 font-medium text-secondary" htmlFor="audit-to">
              To
            </label>
            <Input
              id="audit-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(0);
              }}
              className="h-8 w-40"
            />
          </div>

          <Button variant="secondary" size="sm" onClick={resetFilters}>
            Clear
          </Button>

          <Button variant="secondary" size="sm" onClick={() => void imprimir()} disabled={imprimindo}>
            {imprimindo ? "Preparing…" : "Print"}
          </Button>

          {slug && (
            <a href={auditService.exportUrl(slug, { ...filters, cursor: undefined })} download>
              <Button variant="primary" size="sm">
                Export CSV
              </Button>
            </a>
          )}
        </div>

        <p className="text-13 text-secondary">
          {isLoading ? "Loading…" : `${totalCount} record(s) found.`}
        </p>

        <div className="overflow-x-auto rounded-md border border-subtle">
          <table className="text-sm w-full min-w-[900px] text-left">
            <thead className="bg-surface-2 text-13 text-secondary">
              <tr>
                <th className="px-3 py-2 font-medium">Date and time</th>
                <th className="px-3 py-2 font-medium">User</th>
                <th className="px-3 py-2 font-medium">IP</th>
                <th className="px-3 py-2 font-medium">Action</th>
                <th className="px-3 py-2 font-medium">Record</th>
                <th className="px-3 py-2 font-medium">Changes</th>
              </tr>
            </thead>
            <tbody>
              {visibleLogs.length === 0 && !isLoading && (
                <tr>
                  <td className="px-3 py-6 text-center text-secondary" colSpan={6}>
                    No records for the selected filters.
                  </td>
                </tr>
              )}
              {visibleLogs.map((log) => (
                <tr key={log.id} className="border-t border-subtle align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-secondary">{formatDateTime(log.created_at)}</td>
                  <td className="px-3 py-2 text-primary">{log.actor_email ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-secondary">{log.actor_ip ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-primary">
                    {ACTION_LABELS[log.action] ?? log.action}
                  </td>
                  <td className="px-3 py-2 text-secondary">
                    <RegistroDaLinha log={log} />
                  </td>
                  <td className="px-3 py-2 text-13 text-secondary">{summarizeChanges(log.changes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </Button>
          <span className="text-13 text-secondary">Page {page + 1}</span>
          <Button variant="secondary" size="sm" disabled={!hasNextPage} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>
      <AuditLogsPrintDocument
        titulo={tituloDaImpressao}
        linhas={linhasDaImpressao}
        meta={[
          { label: "Action", value: action ? ACTION_LABELS[action] : "All" },
          { label: "Record type", value: entity ? ENTITY_LABELS[entity] : "All" },
          {
            label: "Period",
            value:
              dateFrom || dateTo
                ? `${dateFrom ? formatDia(dateFrom) : "start"} to ${dateTo ? formatDia(dateTo) : "today"}`
                : "Entire period",
          },
        ]}
      />
    </SettingsContentWrapper>
  );
}

export default observer(AuditoriaSettingsPage);
