/**
 * The notice addressed to the conversation's AGENT.
 *
 * `message.new` is delivered to whoever has the conversation open. That was enough
 * while the agent was only online inside the chat screen. Now the system
 * keeps presence open since login, the queue hands a conversation to someone on
 * another screen, and that person needs a signal: this event carries the customer's
 * name and the start of the message, straight to their sockets.
 *
 * It is a SEPARATE event on purpose. Sending the whole `message.new` to the
 * agent would deliver the conversation content to a screen that is not the chat, and
 * would duplicate the message for whoever already has it open.
 */

export type SessaoDoAviso = {
  id: string;
  assignedAttendantId: string | null;
  clientName?: string | null;
  clientPhone?: string | null;
};

export type MensagemDoAviso = {
  sender: string;
  type: string;
  text: string | null;
};

const SEM_NOME = "Visitor";

/** How to refer to the customer on the agent's screen. */
export function nomeDoCliente(sessao: Pick<SessaoDoAviso, "clientName" | "clientPhone">): string {
  return sessao.clientName || sessao.clientPhone || SEM_NOME;
}

/** One label per message type: an attachment has no text to show. */
const RESUMO_POR_TIPO: Record<string, string> = {
  image: "📷 Image",
  video: "🎬 Video",
  audio: "🎤 Audio",
  file: "📎 File",
};

export function resumoDaMensagem(mensagem: Pick<MensagemDoAviso, "type" | "text">): string {
  return mensagem.text || RESUMO_POR_TIPO[mensagem.type] || "New message";
}

export type AvisoDoAtendente = {
  userId: string;
  payload: { type: "session.client_message"; session_id: string; client_name: string; preview: string };
};

/**
 * Nothing to notify when the conversation is still with the bot or in the queue (no owner),
 * nor when whoever wrote was the agent themselves.
 */
export function avisoDeMensagemDoCliente(sessao: SessaoDoAviso, mensagem: MensagemDoAviso): AvisoDoAtendente | null {
  if (mensagem.sender !== "client") return null;
  if (!sessao.assignedAttendantId) return null;
  return {
    userId: sessao.assignedAttendantId,
    payload: {
      type: "session.client_message",
      session_id: sessao.id,
      client_name: nomeDoCliente(sessao),
      preview: resumoDaMensagem(mensagem),
    },
  };
}
