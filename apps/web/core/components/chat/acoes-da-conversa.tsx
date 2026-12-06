/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useState } from "react";
import { AlertCircle } from "lucide-react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// components
import { bindArquivosDaSolicitacao } from "@/components/solicitacao/arquivos-da-solicitacao";
import {
  buildConfirmacaoDaSolicitacao,
  type ConfirmacaoDaSolicitacao,
} from "@/components/solicitacao/confirmacao-da-solicitacao";
import type { ErroDoCampo, PedidoDeSolicitacao } from "@/components/solicitacao/formulario-da-solicitacao";
import { ModalDeSolicitacao } from "@/components/solicitacao/modal-de-solicitacao";
// services
import { ChatService, chatApi, type ChatMessage, type ChatSession } from "@/services/chat.service";

const chatService = new ChatService();

const mensagemDoErro = (e: unknown, padrao: string) => (e as { detail?: string } | null)?.detail ?? padrao;

const readErros = (e: unknown): ErroDoCampo[] => (e as { errors?: ErroDoCampo[] } | null)?.errors ?? [];

type Props = {
  sessao: ChatSession;
  slug: string;
  apiUrl: string;
  projetos: { value: string; label: string }[];
  /** Address of the conversation (goes in the ticket as a link). */
  chatUrl: string;
  onAtualizada: (sessao: ChatSession) => void;
};

/** Pause and resume apply to a written conversation in service; a call does not pause. */
const PAUSA_DO_STATUS: Record<string, "pause" | "resume"> = { active: "pause", paused: "resume" };

/**
 * Conversation lifecycle actions: open the ticket and pause/resume the
 * service. Whoever shows the button (and decides whether it fits in the header or goes to the
 * "More" menu) is `CabecalhoDaConversa`; the handlers and the modal live here.
 */
export function useAcoesDaConversa({ sessao, slug, apiUrl, projetos, chatUrl, onAtualizada }: Props) {
  const [abrindoChamado, setAbrindoChamado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erros, setErros] = useState<ErroDoCampo[]>([]);
  const [confirmacao, setConfirmacao] = useState<ConfirmacaoDaSolicitacao | null>(null);
  const api = chatApi(apiUrl);
  const pausa = PAUSA_DO_STATUS[sessao.status] ?? "pause";

  // "From the conversation" strategy of the request modal: the from-chat route joins
  // the transcript and the files, and the conversation keeps the shortcut to the ticket.
  const createChamado = async ({ projectId, dados, assetIds }: PedidoDeSolicitacao) => {
    setEnviando(true);
    setErros([]);
    try {
      const chamado = await chatService.createChamadoFromChat(slug, projectId, {
        ...dados,
        session_id: sessao.id,
        chat_url: chatUrl,
      });
      await bindArquivosDaSolicitacao(slug, projectId, chamado.issue.id, assetIds);
      onAtualizada(await api.linkChamado(slug, sessao.id, chamado.issue.id));
      // The modal stays open with the number: the agent copies it and passes it to the customer.
      setConfirmacao(buildConfirmacaoDaSolicitacao(chamado.issue, dados.priority === "urgent"));
      if (chamado.anexos_falharam) {
        setToast({
          type: TOAST_TYPE.WARNING,
          title: `${chamado.anexos_falharam} file(s) could not be attached`,
          message: "The conversation is in the ticket description.",
        });
      }
    } catch (e) {
      setErros(readErros(e));
      setToast({ type: TOAST_TYPE.ERROR, title: "Ticket not opened", message: mensagemDoErro(e, "Try again.") });
    } finally {
      setEnviando(false);
    }
  };

  const closeModal = () => {
    setErros([]);
    setConfirmacao(null);
    setAbrindoChamado(false);
  };

  const changePausa = async () => {
    try {
      onAtualizada(await (pausa === "pause" ? api.pauseSession : api.resumeSession)(slug, sessao.id));
    } catch (e) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not possible", message: mensagemDoErro(e, "Try again.") });
    }
  };

  const modalDoChamado = abrindoChamado && (
    <ModalDeSolicitacao
      workspaceSlug={slug}
      titulo="Open ticket"
      aviso="The conversation and files are attached to the ticket."
      rotuloDoEnvio="Open ticket"
      projetos={projetos}
      inicial={{
        projectId: sessao.project_id ?? "",
        titulo: `Chat ${sessao.protocol}: ${sessao.client_name || sessao.client_phone || "Customer"}`,
        entidadeId: sessao.entity_id ?? "",
      }}
      erros={erros}
      isDescricaoObrigatoria={false}
      confirmacao={confirmacao}
      onConfirmar={(pedido) => void createChamado(pedido)}
      onCancelar={closeModal}
      enviando={enviando}
    />
  );

  return {
    pausa,
    openChamado: () => setAbrindoChamado(true),
    changePausa: () => void changePausa(),
    modalDoChamado,
  };
}

/** Message that did not reach WhatsApp: the agent sees it and resends. */
export function FalhaDeEnvio({
  mensagem,
  slug,
  apiUrl,
  onReenviada,
}: {
  mensagem: ChatMessage;
  slug: string;
  apiUrl: string;
  onReenviada: (mensagem: ChatMessage) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  if (mensagem.status !== "failed") return null;

  const resend = async () => {
    setEnviando(true);
    try {
      onReenviada(await chatApi(apiUrl).resendMessage(slug, mensagem.id));
    } catch (e) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not resent", message: mensagemDoErro(e, "Try again.") });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <span className="flex items-center gap-1 text-danger-primary" title={mensagem.send_error ?? undefined}>
      <AlertCircle className="h-3 w-3" />
      Not sent
      <button onClick={() => void resend()} disabled={enviando} className="underline disabled:opacity-50">
        {enviando ? "Resending…" : "Resend"}
      </button>
    </span>
  );
}
