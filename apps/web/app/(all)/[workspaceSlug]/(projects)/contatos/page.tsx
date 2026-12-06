"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Contact, Pencil, Plus, Search, ToggleLeft, ToggleRight } from "lucide-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Tooltip } from "@plane/propel/tooltip";
import type { TEntityContact } from "@plane/types";
import { cn } from "@plane/utils";
// components
import { BotaoDeWhatsapp } from "@/components/chat/atendente/whatsapp-do-responsavel";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { PageHead } from "@/components/core/page-title";
import { ContatoFormModal, mensagemDeErro } from "@/components/entity-contacts";
import { TiposDeResponsavelModal } from "@/components/entity-contacts/tipos-de-responsavel-modal";
import { LinkListaDeEmails } from "@/components/ouvidoria/link-lista-de-emails";
// hooks
import useDebounce from "@/hooks/use-debounce";
import { useEntities } from "@/hooks/use-entities";
import { useEntityContactsPage, useEntityContactTypes } from "@/hooks/use-entity-contacts";
import { useProject } from "@/hooks/store/use-project";
import { useWorkspace } from "@/hooks/store/use-workspace";
// services
import entityContactService, { type TEntityContactFilters } from "@/services/entity-contact.service";

type TSituacao = "todos" | "ativos" | "inativos";

const SITUACOES: { value: TSituacao; label: string }[] = [
  { value: "todos", label: "Active and inactive" },
  { value: "ativos", label: "Active only" },
  { value: "inativos", label: "Inactive only" },
];

/** `is_active` only goes into the query when the user picks one of the two sides. */
function toFiltroDeSituacao(situacao: TSituacao): boolean | undefined {
  if (situacao === "ativos") return true;
  if (situacao === "inativos") return false;
  return undefined;
}

function SituacaoBadge({ ativo }: { ativo: boolean }) {
  return (
    <span
      className={`text-xs inline-flex rounded-full px-2 py-0.5 font-medium ${
        ativo
          ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
          : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
      }`}
    >
      {ativo ? "Active" : "Inactive"}
    </span>
  );
}

const POR_PAGINA = 50;

/**
 * Single-line cell. Contact names and agency legal names are long
 * ("SERVICO AUTONOMO DE AGUA E ESGOTO DE BANDEIRANTES"); letting them wrap
 * made the row grow and pushed Status and Actions off screen. Truncates
 * with an ellipsis and shows the full text on hover.
 */
function CelulaTruncada({ texto, className }: { texto?: string | null; className?: string }) {
  if (!texto) return <td className={cn("text-secondary-text px-4 py-2.5", className)}>—</td>;
  return (
    <td className={cn("text-secondary-text px-4 py-2.5", className)}>
      <Tooltip tooltipContent={texto} position="top">
        <span className="block truncate">{texto}</span>
      </Tooltip>
    </td>
  );
}

/**
 * Memoized on purpose: without it, opening a filter dropdown re-renders
 * every row on the page, which is what froze the screen with the full list.
 */
const LinhaDeContato = memo(function LinhaDeContato({
  slug,
  contact,
  onEditar,
  onAlternar,
}: {
  slug: string;
  contact: TEntityContact;
  onEditar: (contact: TEntityContact) => void;
  onAlternar: (contact: TEntityContact) => void;
}) {
  const ativo = contact.is_active !== false;
  return (
    <tr className="transition-colors hover:bg-surface-2">
      <CelulaTruncada texto={contact.name} className="font-medium text-primary" />
      <CelulaTruncada texto={contact.type_name} />
      <CelulaTruncada texto={contact.entity_name} />
      <CelulaTruncada texto={contact.phone} />
      <CelulaTruncada texto={contact.email} />
      <td className="px-4 py-2.5">
        <SituacaoBadge ativo={ativo} />
      </td>
      <td className="px-4 py-2.5">
        <div className="flex items-center justify-end gap-1">
          <BotaoDeWhatsapp slug={slug} contato={contact} />
          <button
            type="button"
            onClick={() => onEditar(contact)}
            title="Edit contact"
            className="text-secondary-text hover:bg-surface-3 rounded p-1 transition-colors hover:text-primary"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAlternar(contact)}
            title={ativo ? "Deactivate contact" : "Reactivate contact"}
            className="text-secondary-text hover:bg-surface-3 rounded p-1 transition-colors hover:text-primary"
          >
            {ativo ? <ToggleRight className="h-3.5 w-3.5" /> : <ToggleLeft className="h-3.5 w-3.5" />}
          </button>
        </div>
      </td>
    </tr>
  );
});

function ContatosPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { currentWorkspace } = useWorkspace();

  const [busca, setBusca] = useState("");
  const [entidadeId, setEntidadeId] = useState("");
  const [tipoId, setTipoId] = useState("");
  const [sistemaId, setSistemaId] = useState("");
  const [situacao, setSituacao] = useState<TSituacao>("todos");
  const [modal, setModal] = useState<{ open: boolean; contact?: TEntityContact | null }>({ open: false });
  const [tiposAbertos, setTiposAbertos] = useState(false);

  const buscaAdiada = useDebounce(busca, 300);

  const filtros: TEntityContactFilters = useMemo(
    () => ({
      search: buscaAdiada.trim() || undefined,
      entity_id: entidadeId || undefined,
      type_id: tipoId || undefined,
      project_id: sistemaId || undefined,
      is_active: toFiltroDeSituacao(situacao),
    }),
    [buscaAdiada, entidadeId, tipoId, sistemaId, situacao]
  );

  // Filter changed, go back to the first page: the previous cursor points
  // to a query that no longer exists.
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  useEffect(() => setCursor(undefined), [filtros]);

  const { contacts, total, nextCursor, prevCursor, hasNext, hasPrev, isLoading, error, refetch } =
    useEntityContactsPage(slug, filtros, POR_PAGINA, cursor);
  const { entities } = useEntities(slug);
  const { types } = useEntityContactTypes(slug);
  const { workspaceProjectIds, getProjectById } = useProject();
  const sistemas = (workspaceProjectIds ?? [])
    .map((id) => getProjectById(id))
    .filter((projeto): projeto is NonNullable<typeof projeto> => Boolean(projeto))
    .map((projeto) => ({ value: projeto.id, label: projeto.name }));

  const abrirEdicao = useCallback((contact: TEntityContact) => setModal({ open: true, contact }), []);

  const alternarSituacao = useCallback(
    async (contact: TEntityContact) => {
      const ativar = contact.is_active === false;
      try {
        await entityContactService.update(slug, contact.id, { is_active: ativar });
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: ativar ? "Reactivated" : "Deactivated",
          message: `${contact.name} was ${ativar ? "reactivated" : "deactivated"}.`,
        });
        refetch();
      } catch (erro) {
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Error",
          message: mensagemDeErro(erro, "Failed to change the contact status."),
        });
      }
    },
    [slug, refetch]
  );

  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - Contacts` : "Contacts";
  const semFiltros =
    !filtros.search && !filtros.entity_id && !filtros.type_id && !filtros.project_id && situacao === "todos";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <PageHead title={pageTitle} />

      <div className="flex items-center justify-between border-b border-subtle px-6 py-4">
        <div className="flex items-center gap-2">
          <Contact className="h-5 w-5 text-secondary" />
          <div>
            <h1 className="text-lg font-semibold">Contacts</h1>
            <p className="text-13 text-secondary">
              {total} contact{total !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LinkListaDeEmails slug={slug} />
          <button
            type="button"
            onClick={() => setTiposAbertos(true)}
            className="inline-flex items-center gap-1.5 rounded border border-subtle px-3 py-2 text-13 font-medium text-primary hover:bg-surface-2"
          >
            Contact types
          </button>
          <button
            type="button"
            onClick={() => setModal({ open: true, contact: null })}
            className="inline-flex items-center gap-1.5 rounded bg-accent-primary px-3 py-2 text-13 font-medium text-white hover:bg-accent-primary/90"
          >
            <Plus className="h-4 w-4" />
            New contact
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-subtle px-6 py-3">
        <div className="flex min-w-55 flex-1 items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-2.5 py-1.5">
          <Search className="text-secondary-text h-3.5 w-3.5" />
          <input
            className="text-xs placeholder:text-secondary-text w-full border-none bg-transparent text-primary outline-none"
            placeholder="Search by name, email or phone..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <SelectPesquisavel
          value={entidadeId}
          onChange={setEntidadeId}
          opcoes={(entities ?? []).map((entidade) => ({
            value: entidade.id,
            label: entidade.name,
            descricao: [entidade.city, entidade.state].filter(Boolean).join("/"),
          }))}
          opcaoVazia={{ value: "", label: "All entities" }}
          className="w-56"
          buttonClassName="h-8 text-xs"
        />
        <SelectPesquisavel
          value={tipoId}
          onChange={setTipoId}
          opcoes={types.map((tipo) => ({ value: tipo.id, label: tipo.name }))}
          opcaoVazia={{ value: "", label: "All types" }}
          className="w-48"
          buttonClassName="h-8 text-xs"
        />
        <SelectPesquisavel
          value={sistemaId}
          onChange={setSistemaId}
          opcoes={sistemas}
          opcaoVazia={{ value: "", label: "All systems" }}
          className="w-48"
          buttonClassName="h-8 text-xs"
        />
        <SelectPesquisavel
          value={situacao}
          onChange={(valor) => setSituacao(valor as TSituacao)}
          opcoes={SITUACOES}
          className="w-44"
          buttonClassName="h-8 text-xs"
        />
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {error && (
          <div className="rounded border border-subtle bg-surface-2 px-4 py-3 text-13 text-secondary">
            Could not load the contacts. Try again shortly.
          </div>
        )}

        {!error && isLoading && contacts.length === 0 && (
          <p className="text-sm py-8 text-center text-secondary">Loading contacts...</p>
        )}

        {!error && !isLoading && contacts.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-secondary">
            <Contact className="h-12 w-12 opacity-50" />
            <p className="text-sm">
              {semFiltros
                ? 'No contacts registered. Click "New contact" to get started.'
                : "No contacts found with the current filters."}
            </p>
          </div>
        )}

        {!error && contacts.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-subtle">
            {/* `table-fixed` is what holds the widths: without it the browser gives
                the Name column the space of the longest text and the rest overflows the screen. */}
            <table className="text-xs w-full min-w-225 table-fixed">
              <thead className="text-secondary-text bg-surface-2">
                <tr>
                  <th className="w-[20%] px-4 py-2.5 text-left font-medium">Name</th>
                  <th className="w-[12%] px-4 py-2.5 text-left font-medium">Type</th>
                  <th className="w-[22%] px-4 py-2.5 text-left font-medium">Entity</th>
                  <th className="w-[11%] px-4 py-2.5 text-left font-medium">Phone</th>
                  <th className="w-[17%] px-4 py-2.5 text-left font-medium">E-mail</th>
                  <th className="w-[10%] px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="w-[8%] px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {contacts.map((contact) => (
                  <LinhaDeContato
                    key={contact.id}
                    contact={contact}
                    slug={slug}
                    onEditar={abrirEdicao}
                    onAlternar={alternarSituacao}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!error && (hasPrev || hasNext) && (
          <div className="text-xs mt-3 flex items-center justify-between text-secondary">
            <span>
              Mostrando {contacts.length} de {total}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => setCursor(prevCursor ?? undefined)}
                className="inline-flex items-center gap-1 rounded border border-subtle px-2 py-1 enabled:hover:bg-surface-2 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => setCursor(nextCursor ?? undefined)}
                className="inline-flex items-center gap-1 rounded border border-subtle px-2 py-1 enabled:hover:bg-surface-2 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <TiposDeResponsavelModal open={tiposAbertos} onClose={() => setTiposAbertos(false)} workspaceSlug={slug} />
      <ContatoFormModal
        open={modal.open}
        onClose={() => setModal({ open: false })}
        workspaceSlug={slug}
        contact={modal.contact}
        entityId={entidadeId || null}
        onSaved={() => refetch()}
      />
    </div>
  );
}

export default observer(ContatosPage);
