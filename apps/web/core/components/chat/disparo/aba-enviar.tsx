/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { ENTITY_TYPES } from "@/components/entities/entity-form-modal";
import { groupErrosPorCampo } from "@/components/chat/ligacoes/ligacao-helpers";
import { FILTROS_VAZIOS, buildFiltrosDoEnvio, type EstadoDosFiltros } from "@/components/chat/disparo/disparo-helpers";
import { BOTAO, ERRO_DO_CAMPO, ROTULO, toastErro, toastSucesso } from "@/components/chat/disparo/estilos";
import { useDisparoApi, useMensagensDeDisparo, usePreviaDoEnvio } from "@/components/chat/disparo/use-disparo";
import { SeletorDeTiposDeContato } from "@/components/chat/disparo/seletor-de-tipos-de-contato";
import { CartaoDoChat } from "@/components/chat/cartao-do-chat";
import { useProject } from "@/hooks/store/use-project";
import { useEntities } from "@/hooks/use-entities";
import type { ErroDoDisparo } from "@/services/disparo.service";

type Props = {
  slug: string;
  apiUrl: string;
  mensagemId: string;
  onMensagemChange: (id: string) => void;
  onEnviado: (execucaoId: string) => void;
};

function Previa({ slug, apiUrl, filtros }: { slug: string; apiUrl: string; filtros: EstadoDosFiltros }) {
  const { data, error, isLoading } = usePreviaDoEnvio(apiUrl, slug, buildFiltrosDoEnvio(filtros));
  if (isLoading) return <p className="text-13 text-tertiary">Counting recipients…</p>;
  if (error || !data) return <p className="text-13 text-danger-primary">Could not count the recipients.</p>;
  return (
    <div className="shadow-sm flex flex-col gap-1 rounded-xl border border-subtle bg-surface-1 p-5">
      <span className="text-12 font-medium text-secondary">Recipients</span>
      <span className="text-28 leading-none font-semibold text-primary">{data.total}</span>
      <p className="text-12 text-tertiary">
        {data.without_telefone} without a valid phone and {data.repetidos} repeated number(s) were left out.
      </p>
    </div>
  );
}

export const AbaEnviar = observer(function AbaEnviar({ slug, apiUrl, mensagemId, onMensagemChange, onEnviado }: Props) {
  const api = useDisparoApi(apiUrl);
  const { data: mensagens } = useMensagensDeDisparo(apiUrl, slug);
  const { entities } = useEntities(slug);
  const { workspaceProjectIds, getProjectById } = useProject();
  const [filtros, setFiltros] = useState<EstadoDosFiltros>(FILTROS_VAZIOS);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);

  const opcoesDeMensagem = mensagens.map((m) => ({ value: m.id, label: m.titulo }));
  const opcoesDeEntidade = useMemo(
    () =>
      (entities ?? [])
        .filter((e) => filtros.entityType === null || e.entity_type === filtros.entityType)
        .map((e) => ({ value: e.id, label: e.name })),
    [entities, filtros.entityType]
  );
  const opcoesDeSistema = (workspaceProjectIds ?? [])
    .map((id) => getProjectById(id))
    .filter((p) => !!p)
    .map((p) => ({ value: p!.id, label: p!.name }));
  const mensagem = mensagens.find((m) => m.id === mensagemId);

  const update = (parte: Partial<EstadoDosFiltros>) => setFiltros((f) => ({ ...f, ...parte }));

  const onSend = async () => {
    if (!mensagem) return;
    const previa = await api.previa(slug, buildFiltrosDoEnvio(filtros)).catch(() => null);
    if (!window.confirm(`Send "${mensagem.titulo}" to ${previa?.total ?? 0} recipient(s)?`)) return;
    setErros({});
    setEnviando(true);
    try {
      const execucao = await api.send(slug, mensagem.id, buildFiltrosDoEnvio(filtros));
      toastSucesso("Sending started. Follow it in History.");
      onEnviado(execucao.id);
    } catch (e) {
      setErros(groupErrosPorCampo(e as ErroDoDisparo));
      toastErro(e, "Could not start sending.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
      <CartaoDoChat titulo="Send message" descricao="Choose the message and filter who will receive it.">
        <div className="flex flex-col gap-4">
          <div>
            <span className={ROTULO}>Message</span>
            <SelectPesquisavel
              value={mensagemId}
              onChange={onMensagemChange}
              opcoes={opcoesDeMensagem}
              placeholder="Choose the message"
              searchable
            />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <span className={ROTULO}>Entity type</span>
              <SelectPesquisavel<number | null>
                value={filtros.entityType}
                onChange={(v) => update({ entityType: v, entityId: "" })}
                opcoes={ENTITY_TYPES}
                opcaoVazia={{ value: null, label: "All types" }}
              />
              {erros.entity_type && <p className={ERRO_DO_CAMPO}>{erros.entity_type}</p>}
            </div>
            <div>
              <span className={ROTULO}>Entity</span>
              <SelectPesquisavel
                value={filtros.entityId}
                onChange={(v) => update({ entityId: v })}
                opcoes={opcoesDeEntidade}
                opcaoVazia={{ value: "", label: "All entities" }}
                searchable
              />
              {erros.entity_id && <p className={ERRO_DO_CAMPO}>{erros.entity_id}</p>}
            </div>
            <div>
              <span className={ROTULO}>System</span>
              <SelectPesquisavel
                value={filtros.projectId}
                onChange={(v) => update({ projectId: v })}
                opcoes={opcoesDeSistema}
                opcaoVazia={{ value: "", label: "All systems" }}
                searchable
              />
              {erros.project_id && <p className={ERRO_DO_CAMPO}>{erros.project_id}</p>}
            </div>
          </div>
          <div>
            <span className={ROTULO}>Contact types</span>
            <SeletorDeTiposDeContato
              slug={slug}
              value={filtros.contactTypeIds}
              onChange={(ids) => update({ contactTypeIds: ids })}
              error={erros.contact_type_ids}
            />
          </div>
        </div>
      </CartaoDoChat>
      <aside className="flex flex-col gap-3 lg:sticky lg:top-0 lg:self-start">
        <Previa slug={slug} apiUrl={apiUrl} filtros={filtros} />
        <button onClick={() => void onSend()} disabled={!mensagem || enviando} className={`${BOTAO} w-full`}>
          Send message
        </button>
      </aside>
    </div>
  );
});
