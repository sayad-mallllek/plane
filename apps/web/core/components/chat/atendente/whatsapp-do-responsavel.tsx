/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import type { TEntityContact } from "@plane/types";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// components
import { SeletorDeContato } from "@/components/chat/ligacoes/seletor-de-contato";
import { readErroDoCampo } from "@/components/chat/atendente/atendente-helpers";
// hooks
import { useAppRouter } from "@/hooks/use-app-router";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// services
import { atendenteApi, type ErroDoChat } from "@/services/atendente.service";
import { ChatService } from "@/services/chat.service";

const chatService = new ChatService();

/**
 * Opens (or finds again) the WhatsApp conversation with the responsible person. If a
 * conversation is already open with the number, the server answers 409 with it, and that is the one
 * the agent gets to see.
 */
async function startConversa(apiUrl: string, slug: string, dados: { entity_contact_id: string; message?: string }) {
  try {
    const sessao = await atendenteApi(apiUrl).startWhatsappDoResponsavel(slug, dados);
    return { sessionId: sessao.id, erro: null };
  } catch (e) {
    const recusa = e as ErroDoChat;
    return { sessionId: recusa?.session_id ?? null, erro: recusa?.session_id ? null : recusa };
  }
}

/**
 * "New service" block: pick the responsible person in the registry of
 * responsible people and start the conversation already with entity and system.
 */
export function IniciarPeloResponsavel({
  slug,
  apiUrl,
  mensagem,
  onCreated,
}: {
  slug: string;
  apiUrl: string;
  /** Initial message typed in the same modal. */
  mensagem?: string;
  onCreated: (sessionId: string) => void;
}) {
  const [contato, setContato] = useState<TEntityContact | null>(null);
  const [erro, setErro] = useState<ErroDoChat | null>(null);
  const [enviando, setEnviando] = useState(false);

  const start = async () => {
    if (!contato) return;
    setEnviando(true);
    const { sessionId, erro: recusa } = await startConversa(apiUrl, slug, {
      entity_contact_id: contato.id,
      message: mensagem || undefined,
    });
    setEnviando(false);
    setErro(recusa);
    if (sessionId) return onCreated(sessionId);
    if (!recusa?.errors?.length)
      setToast({ type: TOAST_TYPE.ERROR, title: "Conversation not started", message: recusa?.detail ?? "Try again." });
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-12 font-medium text-secondary">Responsible person (customer record)</span>
      <SeletorDeContato
        workspaceSlug={slug}
        value={contato}
        onChange={setContato}
        error={readErroDoCampo(erro, "entity_contact_id")}
      />
      {contato && (
        <button
          type="button"
          onClick={() => void start()}
          disabled={enviando}
          className="text-sm flex items-center justify-center gap-2 rounded-xl bg-accent-primary px-4 py-2.5 font-medium text-on-color disabled:opacity-50"
        >
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
          Start conversation with {contato.name}
        </button>
      )}
    </div>
  );
}

/**
 * Button of the contacts screen: starts the WhatsApp conversation with the responsible person and
 * opens the service on it.
 */
export function BotaoDeWhatsapp({ slug, contato }: { slug: string; contato: TEntityContact }) {
  const router = useAppRouter();
  const { can } = useMyWorkspaceActions(slug);
  const [enviando, setEnviando] = useState(false);
  // Only whoever serves in the chat converses; without a phone, there is nothing to open.
  if (!contato.phone || !can("chat.atender")) return null;

  const start = async () => {
    setEnviando(true);
    try {
      const { api_url } = await chatService.getConfig(slug);
      const { sessionId, erro } = await startConversa(api_url, slug, { entity_contact_id: contato.id });
      if (sessionId) return router.push(`/${slug}/chat/?sessao=${sessionId}`);
      setToast({ type: TOAST_TYPE.ERROR, title: "Conversation not started", message: erro?.detail ?? "Try again." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Conversation not started", message: "The chat is not available." });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void start()}
      disabled={enviando}
      title="Conversar no WhatsApp"
      className="rounded p-1 text-secondary transition-colors hover:bg-layer-2 hover:text-primary disabled:opacity-50"
    >
      {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
    </button>
  );
}
