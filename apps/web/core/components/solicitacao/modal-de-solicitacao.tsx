/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useRef, useState } from "react";
import { observer } from "mobx-react";
// plane imports
import type { EditorRefApi } from "@plane/editor";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Button } from "@plane/propel/button";
import { EModalPosition, EModalWidth, ModalCore, ToggleSwitch } from "@plane/ui";
import { copyTextToClipboard } from "@plane/utils";
// components
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { RichTextEditor } from "@/components/editor/rich-text/editor";
import { BlocoDaWiki } from "@/components/solicitacao/bloco-da-wiki";
import { buildImagensDaSolicitacao } from "@/components/solicitacao/imagens-da-solicitacao";
import type { ConfirmacaoDaSolicitacao } from "@/components/solicitacao/confirmacao-da-solicitacao";
import { ORIENTACAO_DA_ABERTURA } from "@/components/solicitacao/orientacao-da-abertura";
import { buildTextoDaBuscaNaWiki } from "@/components/solicitacao/sugestoes-da-wiki";
import {
  buildPedidoDaSolicitacao,
  findPendenciaDaSolicitacao,
  readErroDoCampoDaSolicitacao,
  type ErroDoCampo,
  type FormularioDaSolicitacao,
  type PedidoDeSolicitacao,
} from "@/components/solicitacao/formulario-da-solicitacao";
// hooks
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useModulosDoSistema } from "@/hooks/use-chat-atendimento";
import { useEntities } from "@/hooks/use-entities";
// services
import { WorkspaceService } from "@/services/workspace.service";

const workspaceService = new WorkspaceService();

type Props = {
  workspaceSlug: string;
  titulo: string;
  aviso?: string;
  rotuloDoEnvio: string;
  projetos: { value: string; label: string }[];
  inicial?: Partial<FormularioDaSolicitacao>;
  /** Fields rejected by the API (`errors: [{ path, message }]`). */
  erros?: ErroDoCampo[];
  enviando?: boolean;
  /** On the standalone one the description is required; from the conversation it is the transcript. */
  isDescricaoObrigatoria?: boolean;
  /** After opening: the modal shows the number for the agent to copy. */
  confirmacao?: ConfirmacaoDaSolicitacao | null;
  onConfirmar: (pedido: PedidoDeSolicitacao) => void;
  onCancelar: () => void;
};

const ROTULO = "mb-1 block text-12 font-medium text-secondary";

function ErroDoCampoDaTela({ mensagem }: { mensagem?: string }) {
  if (!mensagem) return null;
  return <span className="mt-1 block text-11 text-danger-primary">{mensagem}</span>;
}

const copyNumero = async (numero: string) => {
  await copyTextToClipboard(numero);
  setToast({ type: TOAST_TYPE.SUCCESS, title: "Number copied", message: numero });
};

/** The opened request: the big number, to copy and give to the customer. */
function ConfirmacaoDaAbertura(props: {
  confirmacao: ConfirmacaoDaSolicitacao;
  isClienteParado: boolean;
  onFechar: () => void;
}) {
  const { confirmacao, isClienteParado, onFechar } = props;
  return (
    <div className="space-y-4 p-5">
      <h2 className="text-15 font-semibold text-primary">Request opened</h2>
      <div className="rounded-md border border-subtle bg-surface-2 p-4">
        <p className="text-12 text-secondary">Number for the customer</p>
        <div className="mt-1 flex items-center gap-3">
          <span className="font-mono text-24 font-semibold text-primary select-all">
            {confirmacao.numeroParaOCliente}
          </span>
          <button
            type="button"
            onClick={() => void copyNumero(confirmacao.numeroParaOCliente)}
            className="rounded-md border border-subtle px-2.5 py-1 text-12 text-secondary hover:bg-layer-1"
          >
            Copy
          </button>
        </div>
        {confirmacao.numeroNoSistema && (
          <p className="mt-2 text-12 text-tertiary">No sistema: {confirmacao.numeroNoSistema}</p>
        )}
      </div>
      <p className={isClienteParado ? "text-13 font-medium text-danger-primary" : "text-13 text-secondary"}>
        {confirmacao.aviso}
      </p>
      <div className="flex justify-end">
        <button onClick={onFechar} className="rounded-md bg-accent-primary px-3 py-1.5 text-13 text-on-color">
          Close
        </button>
      </div>
    </div>
  );
}

/**
 * The open-request modal: the same from the chat conversation and from the
 * "New request" button for people who only open requests, in the format of the create
 * ticket modal: system, module and entity side by side, title, details as rich
 * text and "customer blocked" (urgent priority).
 * The sender is whoever opened the modal (see `useAcoesDaConversa` and
 * `useSolicitacaoAvulsa`).
 */
export const ModalDeSolicitacao = observer(function ModalDeSolicitacao(props: Props) {
  const {
    workspaceSlug,
    titulo,
    aviso,
    rotuloDoEnvio,
    projetos,
    inicial = {},
    erros = [],
    enviando = false,
    isDescricaoObrigatoria = true,
    confirmacao = null,
    onConfirmar,
    onCancelar,
  } = props;
  const editorRef = useRef<EditorRefApi>(null);
  const [formulario, setFormulario] = useState<FormularioDaSolicitacao>({
    projectId: inicial.projectId ?? "",
    titulo: inicial.titulo ?? "",
    moduloId: "",
    entidadeId: inicial.entidadeId ?? "",
    complementoHtml: "<p></p>",
    clienteParado: false,
    assetIds: [],
  });
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();

  // The editor keeps the functions from the first render: the system comes from the ref,
  // always the current one (see imagens-da-solicitacao).
  const sistemaAtual = useRef(formulario.projectId);
  sistemaAtual.current = formulario.projectId;
  const { uploadImagem, duplicateImagem } = buildImagensDaSolicitacao({
    workspaceSlug,
    readProjectId: () => sistemaAtual.current,
    upload: uploadEditorAsset,
    duplicate: duplicateEditorAsset,
    keepAsset: (assetId) => setFormulario((atual) => ({ ...atual, assetIds: [...atual.assetIds, assetId] })),
    onSemSistema: (mensagem) => setToast({ type: TOAST_TYPE.WARNING, title: mensagem }),
  });
  const { currentWorkspace } = useWorkspace();
  const { modulos } = useModulosDoSistema(workspaceSlug, formulario.projectId);
  const { entities } = useEntities(workspaceSlug);

  const change = (mudanca: Partial<FormularioDaSolicitacao>) => setFormulario((atual) => ({ ...atual, ...mudanca }));
  const pendencia = findPendenciaDaSolicitacao(formulario, { isDescricaoObrigatoria });
  const erroDe = (path: string) => readErroDoCampoDaSolicitacao(erros, path);

  return (
    // ModalCore opens in a portal, outside the sidebar: a `fixed` mounted
    // inside it ended up stuck to the panel, squeezed under the button.
    <ModalCore isOpen handleClose={onCancelar} position={EModalPosition.TOP} width={EModalWidth.VXL}>
      {confirmacao ? (
        <ConfirmacaoDaAbertura
          confirmacao={confirmacao}
          isClienteParado={formulario.clienteParado}
          onFechar={onCancelar}
        />
      ) : (
        <div className="flex flex-col">
          <div className="rounded-t-lg bg-surface-1 p-5 pb-3">
            <h3 className="pb-2 text-h4-medium text-secondary">{titulo}</h3>
            {aviso && <p className="mb-2 text-12 text-secondary">{aviso}</p>}
            <p className="mb-3 rounded-md bg-layer-1 px-3 py-2 text-12 text-secondary">{ORIENTACAO_DA_ABERTURA}</p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <p className={ROTULO}>System</p>
                <SelectPesquisavel
                  value={formulario.projectId}
                  onChange={(projectId) => change({ projectId, moduloId: "" })}
                  opcoes={projetos}
                  placeholder="Select the system"
                  searchPlaceholder="Search system"
                />
              </div>
              <div className="min-w-0">
                {/* The legacy "menu path": which part of the system the problem happens in. */}
                <p className={ROTULO}>Module (menu where it happens)</p>
                <SelectPesquisavel
                  value={formulario.moduloId}
                  onChange={(moduloId) => change({ moduloId })}
                  opcoes={modulos}
                  opcaoVazia={{ value: "", label: "None" }}
                  placeholder="Choose the menu"
                  searchPlaceholder="Search module"
                  disabled={!formulario.projectId}
                />
                <ErroDoCampoDaTela mensagem={erroDe("module_id")} />
              </div>
              <div className="min-w-0">
                <p className={ROTULO}>Entity</p>
                <SelectPesquisavel
                  value={formulario.entidadeId}
                  onChange={(entidadeId) => change({ entidadeId })}
                  opcoes={(entities ?? []).map((e) => ({ value: e.id, label: e.name }))}
                  placeholder="Select the entity"
                  searchPlaceholder="Search entity"
                />
                <ErroDoCampoDaTela mensagem={erroDe("entity_id")} />
              </div>
            </div>

            <input
              value={formulario.titulo}
              onChange={(e) => change({ titulo: e.target.value })}
              maxLength={250}
              placeholder="Title"
              aria-label="Title"
              className="mt-4 w-full rounded-md border-[0.5px] border-subtle bg-transparent px-3 py-2 text-body-sm-regular text-primary outline-none placeholder:text-placeholder focus:border-accent-strong"
            />
          </div>

          <div className="space-y-3 bg-surface-1 px-5 pb-4">
            <RichTextEditor
              editable
              id="complemento-da-solicitacao"
              ref={editorRef}
              initialValue="<p></p>"
              workspaceSlug={workspaceSlug}
              workspaceId={currentWorkspace?.id ?? ""}
              projectId={formulario.projectId || undefined}
              dragDropEnabled={false}
              onChange={(_json: object, html: string) => change({ complementoHtml: html })}
              placeholder={
                isDescricaoObrigatoria
                  ? "Problem description: what the customer did and the error message"
                  : "Details (optional)"
              }
              searchMentionCallback={async (payload) =>
                await workspaceService.searchEntity(workspaceSlug, { ...payload, project_id: formulario.projectId })
              }
              uploadFile={uploadImagem}
              duplicateFile={duplicateImagem}
              containerClassName="min-h-[220px] rounded-md border-[0.5px] border-subtle px-3 py-2"
            />
            <ErroDoCampoDaTela mensagem={erroDe("description_html")} />

            <BlocoDaWiki
              workspaceSlug={workspaceSlug}
              texto={buildTextoDaBuscaNaWiki(formulario.titulo, formulario.complementoHtml)}
              projectId={formulario.projectId || undefined}
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-b-lg border-t-[0.5px] border-subtle bg-surface-1 px-5 py-3">
            <button
              type="button"
              onClick={() => change({ clienteParado: !formulario.clienteParado })}
              className="inline-flex items-center gap-1.5"
            >
              <ToggleSwitch value={formulario.clienteParado} onChange={() => {}} size="sm" />
              <span
                className={
                  formulario.clienteParado ? "text-13 font-medium text-danger-primary" : "text-13 text-secondary"
                }
              >
                Cliente parado (prioridade urgente)
              </span>
            </button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="lg" onClick={onCancelar}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => onConfirmar(buildPedidoDaSolicitacao(formulario))}
                disabled={Boolean(pendencia) || enviando}
                loading={enviando}
                title={pendencia ?? rotuloDoEnvio}
              >
                {enviando ? "Sending…" : rotuloDoEnvio}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ModalCore>
  );
});
