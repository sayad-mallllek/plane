/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Check, MessageSquareWarning } from "lucide-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// components
import { PageHead } from "@/components/core/page-title";
import { GavetaDaSolicitacao } from "@/components/inbox/global/gaveta-da-solicitacao";
import type { SolicitacaoAberta } from "@/components/inbox/global/modo-da-gaveta";
import {
  AvisoDaPagina,
  CabecalhoDaPagina,
  Paginacao,
  botaoSecundario,
  campoFiltro,
} from "@/components/ouvidoria/comum";
import { BlocoDaSolicitacao } from "@/components/ouvidoria/bloco-da-solicitacao";
import { buildPaginaCursor, formatDataHora } from "@/components/ouvidoria/helpers";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useOuvidoria, useOuvidoriaPermissoes } from "@/hooks/use-ouvidoria";
// services
import type { TOuvidoria } from "@/services/ouvidoria.service";

const POR_PAGINA = 20;

const TIPOS = [
  { value: "", label: "All types" },
  { value: "sugestao", label: "Suggestions" },
  { value: "reclamacao", label: "Complaints" },
];

const LEITURA = [
  { value: "", label: "Read and unread" },
  { value: "false", label: "Unread" },
  { value: "true", label: "Read" },
];

function SituacaoDeLeitura({ item, onMarkLida }: { item: TOuvidoria; onMarkLida: (id: string) => void }) {
  if (item.is_read) {
    return (
      <span className="text-12 text-secondary">
        Read by {item.read_by?.display_name ?? "someone"} on {formatDataHora(item.read_at)}
      </span>
    );
  }
  return (
    <button type="button" className={botaoSecundario} onClick={() => onMarkLida(item.id)}>
      <Check className="h-3.5 w-3.5" />
      Mark as read
    </button>
  );
}

function OuvidoriaPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { currentWorkspace } = useWorkspace();
  const { canReadOuvidoria, canCriarSolicitacao, isLoading: isLoadingPermissoes } = useOuvidoriaPermissoes(slug);
  const [kind, setKind] = useState("");
  const [read, setRead] = useState("");
  const [pagina, setPagina] = useState(0);
  // The request opens in a drawer over the ombudsman, without changing screens.
  const [solicitacaoAberta, setSolicitacaoAberta] = useState<SolicitacaoAberta | null>(null);
  const { data, error, isLoading, refetch, markLida, createSolicitacao } = useOuvidoria(
    slug,
    { kind, read, cursor: buildPaginaCursor(POR_PAGINA, pagina) },
    canReadOuvidoria
  );

  const setFiltro = (aplicar: () => void) => {
    aplicar();
    setPagina(0);
  };

  // What was done in the drawer (accept, close) changes the process shown in the list.
  const onCloseSolicitacao = () => {
    setSolicitacaoAberta(null);
    void refetch();
  };

  const onMarkLida = async (id: string) => {
    try {
      await markLida(id);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Could not mark as read. Try again." });
    }
  };

  const total = data?.total_count ?? 0;
  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - Ombudsman` : "Ombudsman";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <PageHead title={pageTitle} />
      <CabecalhoDaPagina
        icone={<MessageSquareWarning className="h-5 w-5 text-secondary" />}
        titulo="Ombudsman"
        subtitulo={canReadOuvidoria ? `${total} ${total === 1 ? "record" : "records"}` : undefined}
      />

      {!isLoadingPermissoes && !canReadOuvidoria && (
        <div className="p-6">
          <AvisoDaPagina>You do not have permission to view the ombudsman.</AvisoDaPagina>
        </div>
      )}

      {canReadOuvidoria && (
        <>
          <div className="flex flex-wrap items-center gap-3 border-b border-subtle px-6 py-3 text-12">
            <select
              aria-label="Type"
              value={kind}
              onChange={(e) => setFiltro(() => setKind(e.target.value))}
              className={campoFiltro}
            >
              {TIPOS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Read status"
              value={read}
              onChange={(e) => setFiltro(() => setRead(e.target.value))}
              className={campoFiltro}
            >
              {LEITURA.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-6">
            {error && <AvisoDaPagina>Could not load the ombudsman. Try again shortly.</AvisoDaPagina>}
            {isLoading && <div className="h-32 animate-pulse rounded-lg border border-subtle bg-surface-2" />}
            {!isLoading && !error && !data?.results.length && (
              <p className="py-10 text-center text-13 text-secondary">No records found.</p>
            )}
            {data?.results.map((item) => (
              <div
                key={item.id}
                className={`rounded-lg border p-4 ${item.is_read ? "border-subtle" : "border-accent-primary/40 bg-accent-primary/5"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-13 font-semibold">
                      {item.kind_label} · {item.entity?.name ?? "Entity not identified"}
                    </p>
                    <p className="text-12 text-secondary">
                      {item.name}
                      {item.phone ? ` · ${item.phone}` : ""} · {formatDataHora(item.created_at)}
                      {item.protocol ? ` · Protocol ${item.protocol}` : ""}
                    </p>
                  </div>
                  <SituacaoDeLeitura item={item} onMarkLida={onMarkLida} />
                </div>
                <p className="mt-2 text-13 whitespace-pre-wrap">{item.message}</p>
                <BlocoDaSolicitacao
                  slug={slug}
                  item={item}
                  canCriar={canCriarSolicitacao}
                  onCriar={createSolicitacao}
                  onAbrir={setSolicitacaoAberta}
                />
              </div>
            ))}
            <Paginacao
              pagina={pagina}
              hasPrev={!!data?.prev_page_results}
              hasNext={!!data?.next_page_results}
              onChange={setPagina}
            />
          </div>
        </>
      )}
      {solicitacaoAberta && (
        <GavetaDaSolicitacao
          key={solicitacaoAberta.issueId}
          workspaceSlug={slug}
          solicitacao={solicitacaoAberta}
          onClose={onCloseSolicitacao}
        />
      )}
    </div>
  );
}

export default observer(OuvidoriaPage);
