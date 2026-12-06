/**
 * The notice that appears inside the screen when a new notification arrives. A stalled
 * client (`data.urgente`) comes as an alert: it is what Quality must not miss.
 */

/** As `GET /users/notifications/` returns it: the text comes in `message_html`. */
type NotificacaoNova = { title?: string | null; message_html?: string | null; data?: { urgente?: boolean } | null };

export type AvisoNaTela = { tipo: "alerta" | "informacao"; titulo: string; mensagem: string };

export const buildAvisoNaTela = (notificacao: NotificacaoNova): AvisoNaTela => ({
  tipo: notificacao.data?.urgente ? "alerta" : "informacao",
  titulo: notificacao.title || "Ticket update",
  mensagem: notificacao.message_html || "",
});
