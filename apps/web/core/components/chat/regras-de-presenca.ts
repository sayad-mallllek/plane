/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Agent presence rules.
 *
 * The chat considers an agent online if they have a live WebSocket on the server. Until
 * now that socket was only created inside the chat screen: whoever did not open the screen stayed
 * offline all day and the queue never delivered a service to them. Presence
 * became system-wide, and this file holds its decisions, all
 * pure, so they can be tested without a browser.
 */

export type EstadoDaPresenca = {
  /** Workspace open right now. Without it there is nobody to connect to. */
  slug: string | undefined;
  /** `enabled` of the chat configuration in the workspace. */
  chatHabilitado: boolean;
  /** The person has a role that serves (same question as the server's `ehAtendente`). */
  podeAtender: boolean;
};

/** Keeping presence open only makes sense for whoever will actually serve. */
export function shouldConnectPresenca(estado: EstadoDaPresenca): boolean {
  if (!estado.slug) return false;
  if (!estado.chatHabilitado) return false;
  return estado.podeAtender;
}

/**
 * Wait between reconnection attempts.
 *
 * Reconnecting every 3 seconds forever, as it was before, multiplies the
 * flood when the chat server goes down: it is every browser in the company
 * knocking on the door at the same time. Doubling up to the cap, the first drop still
 * resolves in seconds and the long outage does not turn into an attack on the server itself.
 */
export const RECONEXAO = { inicialMs: 2000, tetoMs: 30000 } as const;

export function delayDaReconexao(tentativa: number): number {
  const numero = Math.max(1, Math.floor(tentativa));
  return Math.min(RECONEXAO.tetoMs, RECONEXAO.inicialMs * 2 ** (numero - 1));
}

/**
 * Is the person on the agent screen of this workspace?
 *
 * The comparison is by segment: `/quality/chat-view/...` is the read-only
 * transcript, not the screen that already shows the service arriving, so there the notice
 * still applies.
 */
export function isTelaDoChat(pathname: string | null | undefined, slug: string): boolean {
  if (!pathname || !slug) return false;
  const partes = pathname.split("/").filter(Boolean);
  return partes[0] === slug && partes[1] === "chat";
}

export type EventoDoChat = {
  type: string;
  session_id?: string;
  client_name?: string | null;
  preview?: string | null;
};

export type ContextoDoAviso = {
  /** On the chat screen the screen itself notifies; two notices for the same fact are irritating. */
  naTelaDoChat: boolean;
};

export type AvisoDeAtendimento = {
  /** Identifies the notice so the same one is not stacked several times. */
  chave: string;
  titulo: string;
  corpo: string;
};

const SEM_NOME = "Visitor";
const CHAMADO_A_AGIR = "Open the chat to reply.";

/**
 * One text per event type.
 *
 * Map instead of an `if` chain: a new event is one line here, and whatever is not
 * in the map simply does not become a notice.
 */
const TEXTO_DO_EVENTO: Record<string, (evento: EventoDoChat, nome: string) => { titulo: string; corpo: string }> = {
  "session.assigned": (_evento, nome) => ({ titulo: `New service from ${nome}.`, corpo: CHAMADO_A_AGIR }),
  "session.transferred": (_evento, nome) => ({
    titulo: `Service from ${nome} transferred to you.`,
    corpo: CHAMADO_A_AGIR,
  }),
  "session.client_message": (evento, nome) => ({
    titulo: `New message from ${nome}.`,
    corpo: evento.preview || CHAMADO_A_AGIR,
  }),
};

export function avisoDoEvento(evento: EventoDoChat, contexto: ContextoDoAviso): AvisoDeAtendimento | null {
  if (contexto.naTelaDoChat) return null;
  const texto = TEXTO_DO_EVENTO[evento.type];
  if (!texto) return null;
  const { titulo, corpo } = texto(evento, evento.client_name || SEM_NOME);
  return { chave: `${evento.type}:${evento.session_id ?? ""}`, titulo, corpo };
}
