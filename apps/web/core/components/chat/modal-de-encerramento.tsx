/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useState } from "react";
import { Plus, Search, UserRound, X } from "lucide-react";
import type { TEntityContact } from "@plane/types";
// components
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { ContatoFormModal, descricaoDoContato } from "@/components/entity-contacts";
// hooks
import { useChatMotivos, useModulosDoSistema } from "@/hooks/use-chat-atendimento";
import useDebounce from "@/hooks/use-debounce";
import { useEntities } from "@/hooks/use-entities";
import { useEntityContacts } from "@/hooks/use-entity-contacts";
// services
import type { DadosDoEncerramento } from "@/services/chat.service";

export type { DadosDoEncerramento };

type Props = {
  sessao: {
    protocol: string;
    client_name?: string | null;
    client_phone?: string | null;
    client_email?: string | null;
    project_id?: string | null;
    project_name?: string | null;
    project_identifier?: string | null;
    contact_entity_id?: string | null;
    entity_contact_id?: string | null;
    entity_id?: string | null;
  };
  workspaceSlug: string;
  /** Chat-backend address: the reasons catalog comes from there. */
  apiUrl: string;
  projetos: { value: string; label: string }[];
  onConfirmar: (dados: DadosDoEncerramento) => void;
  onCancelar: () => void;
  /** While the closing is going to the server. */
  enviando?: boolean;
};

/** No searching the whole database on every keystroke: two letters already filter well. */
const MINIMO_PARA_BUSCAR = 2;

const CAIXA =
  "w-full rounded-md border border-subtle bg-surface-2 px-3 py-2 text-13 text-primary outline-none focus:border-accent-strong";

/**
 * Service closing: classifies the system and says who the customer was.
 *
 * Reproduces what the old service desk did — pick the support system and, if the
 * person was not registered, register them on the spot, without leaving the screen. Without
 * this the service closes without saying what it was about and the customer stays anonymous
 * forever, because afterwards nobody comes back to complete it.
 *
 * The contact is the SAME registry as the rest of the system (entities, technical visit):
 * whoever the bot identified by phone is who shows up here already selected.
 *
 * The system is only requested when the conversation has not yet become a request: in that
 * case it already carries the project and asking again would be rework.
 */
export function ModalDeEncerramento({
  sessao,
  workspaceSlug,
  apiUrl,
  projetos,
  onConfirmar,
  onCancelar,
  enviando = false,
}: Props) {
  const precisaDeProjeto = !sessao.project_id;
  const [projeto, setProjeto] = useState("");
  // Service desk classification: entity (required), reason type, feature and note.
  const [entidade, setEntidade] = useState(sessao.entity_id ?? sessao.contact_entity_id ?? "");
  const [motivo, setMotivo] = useState("");
  const [modulo, setModulo] = useState("");
  const [observacao, setObservacao] = useState("");
  const { entities } = useEntities(workspaceSlug);
  const { motivos } = useChatMotivos(apiUrl, workspaceSlug);
  const { modulos } = useModulosDoSistema(workspaceSlug, projeto || sessao.project_id);
  // Already searches by the e-mail the customer gave: if they have a record, it shows up to link.
  const [busca, setBusca] = useState(sessao.client_email ?? "");
  const [contatoId, setContatoId] = useState(sessao.entity_contact_id ?? "");
  const [contatoEscolhido, setContatoEscolhido] = useState<TEntityContact | null>(null);
  const [cadastroAberto, setCadastroAberto] = useState(false);

  const termo = useDebounce(busca.trim(), 300);
  const buscando = termo.length >= MINIMO_PARA_BUSCAR;
  const { contacts, isLoading } = useEntityContacts(buscando ? workspaceSlug : undefined, {
    search: termo,
    is_active: true,
  });

  const selecionar = (contato: TEntityContact) => {
    setContatoId(contato.id);
    setContatoEscolhido(contato);
    setBusca("");
    // The contact belongs to an entity: already fills it in, the agent only changes it if needed.
    if (contato.entity_id && !entidade) setEntidade(contato.entity_id);
  };

  const escolherProjeto = (valor: string) => {
    setProjeto(valor);
    setModulo("");
  };

  const limparContato = () => {
    setContatoId("");
    setContatoEscolhido(null);
  };

  const confirmar = () =>
    onConfirmar({
      ...(precisaDeProjeto && projeto ? { project_id: projeto } : {}),
      ...(contatoId ? { contact: { contact_id: contatoId } } : {}),
      entity_id: entidade,
      motivo,
      ...(modulo ? { module_id: modulo } : {}),
      ...(observacao.trim() ? { note: observacao.trim() } : {}),
    });

  const pendencia = [
    [precisaDeProjeto && !projeto, "Choose the served system."],
    [!entidade, "Choose the entity."],
    [!motivo, "Choose the reason."],
  ].find(([falta]) => falta)?.[1] as string | undefined;
  const opcoesDeEntidade = (entities ?? []).map((e) => ({ value: e.id, label: e.name }));
  const opcoesDeMotivo = motivos.map((m) => ({ value: m.label, label: m.label }));

  // Whoever the bot identified by phone arrives without the record loaded: the name
  // of the service is the contact's own, and serves to show the choice.
  const nomeDoContato = contatoEscolhido?.name ?? (contatoId ? sessao.client_name : null);
  const descricao = contatoEscolhido ? descricaoDoContato(contatoEscolhido) : (sessao.client_phone ?? "");

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        onClick={onCancelar}
        role="presentation"
      >
        <div
          className="shadow-xl w-full max-w-md rounded-xl border border-subtle bg-surface-1 p-5"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          onKeyDown={(e) => e.key === "Escape" && onCancelar()}
        >
          <h2 className="text-15 font-semibold text-primary">End conversation</h2>
          <p className="mt-1 text-12 text-secondary">
            Protocol {sessao.protocol}. The customer receives the closing message and the satisfaction survey.
          </p>

          <div className="mt-4 space-y-4">
            {precisaDeProjeto ? (
              <div>
                <p className="mb-1 block text-12 font-medium text-secondary">Served system</p>
                <SelectPesquisavel
                  value={projeto}
                  onChange={escolherProjeto}
                  opcoes={projetos}
                  placeholder="Select the system"
                  searchPlaceholder="Search system"
                />
              </div>
            ) : (
              <p className="rounded-md border border-subtle bg-layer-1 px-3 py-2 text-12 text-secondary">
                Already classified as{" "}
                <strong className="text-primary">{sessao.project_name ?? sessao.project_identifier}</strong>.
              </p>
            )}

            <div>
              <p className="mb-1 block text-12 font-medium text-secondary">Entity</p>
              <SelectPesquisavel
                value={entidade}
                onChange={setEntidade}
                opcoes={opcoesDeEntidade}
                placeholder="Select the entity"
                searchPlaceholder="Search entity"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1 block text-12 font-medium text-secondary">Reason</p>
                <SelectPesquisavel
                  value={motivo}
                  onChange={setMotivo}
                  opcoes={opcoesDeMotivo}
                  placeholder="Select"
                />
              </div>
              <div>
                <p className="mb-1 block text-12 font-medium text-secondary">Feature</p>
                <SelectPesquisavel
                  value={modulo}
                  onChange={setModulo}
                  opcoes={modulos}
                  opcaoVazia={{ value: "", label: "None" }}
                  placeholder="Optional"
                  searchPlaceholder="Search module"
                  disabled={!(projeto || sessao.project_id)}
                />
              </div>
            </div>

            <div>
              <p className="mb-1 block text-12 font-medium text-secondary">Note</p>
              <textarea
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="Optional"
                className={CAIXA}
              />
            </div>

            <div className="space-y-3 rounded-md border border-subtle p-3">
              <p className="text-12 font-medium text-secondary">Contact</p>

              {nomeDoContato ? (
                <div className="flex items-start gap-2 rounded-md border border-subtle bg-layer-1 px-3 py-2">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-13 text-primary">{nomeDoContato}</p>
                    {descricao && <p className="truncate text-11 text-secondary">{descricao}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={limparContato}
                    title="Change contact"
                    className="rounded p-1 text-secondary hover:bg-surface-2"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-secondary" />
                    <input
                      autoFocus
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Search contact by name, e-mail or phone"
                      className={`${CAIXA} pl-8`}
                    />
                  </div>

                  {buscando && (
                    <div className="max-h-44 overflow-y-auto rounded-md border border-subtle">
                      {contacts.map((contato) => (
                        <button
                          key={contato.id}
                          type="button"
                          onClick={() => selecionar(contato)}
                          className="block w-full px-3 py-2 text-left hover:bg-layer-1"
                        >
                          <p className="truncate text-13 text-primary">{contato.name}</p>
                          {descricaoDoContato(contato) && (
                            <p className="truncate text-11 text-secondary">{descricaoDoContato(contato)}</p>
                          )}
                        </button>
                      ))}
                      {contacts.length === 0 && (
                        <p className="px-3 py-2 text-12 text-secondary">
                          {isLoading ? "Searching…" : "No contact found."}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setCadastroAberto(true)}
                className="flex items-center gap-1.5 text-12 text-accent-primary hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Register contact
              </button>
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              onClick={onCancelar}
              className="rounded-md border border-subtle px-3 py-1.5 text-13 text-secondary hover:bg-layer-1"
            >
              Cancel
            </button>
            <button
              onClick={confirmar}
              disabled={Boolean(pendencia) || enviando}
              className="rounded-md bg-danger-primary px-3 py-1.5 text-13 text-on-color disabled:cursor-not-allowed disabled:opacity-50"
              title={pendencia ?? "End"}
            >
              {enviando ? "Ending…" : "End"}
            </button>
          </div>
        </div>
      </div>

      {/*
        The backdrop `onClick` outside the closing box
        closes the closing, and React propagates the click through the
        component tree even with the dialog portal — inside there, typing in the
        registration would close the screen underneath.
      */}
      <ContatoFormModal
        open={cadastroAberto}
        onClose={() => setCadastroAberto(false)}
        workspaceSlug={workspaceSlug}
        entityId={sessao.contact_entity_id ?? null}
        nomeInicial={sessao.client_name ?? ""}
        telefoneInicial={sessao.client_phone ?? ""}
        emailInicial={sessao.client_email ?? ""}
        onSaved={selecionar}
      />
    </>
  );
}
