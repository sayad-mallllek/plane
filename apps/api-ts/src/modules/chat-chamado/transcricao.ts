/**
 * The chat conversation as HTML for the ticket description.
 *
 * The text came from whoever wrote in the chat (including the client, via WhatsApp),
 * so everything is ESCAPED: the ticket description is rendered as HTML in the
 * editor, and a `<script>` typed by the client must not become markup.
 */

export type SessaoDoChat = {
  protocol: string;
  client_name: string | null;
  client_phone: string | null;
  channel: string;
  created_at: Date;
};

export type MensagemDoChat = {
  sender: string;
  sender_name: string | null;
  type: string;
  text: string | null;
  media_key: string | null;
  media_name: string | null;
  deleted_at: Date | null;
  created_at: Date;
};

const ESCAPE: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (texto: string): string => texto.replace(/[&<>"']/g, (c) => ESCAPE[c]!);

const QUEM: Record<string, string> = { client: "Client", attendant: "Agent", bot: "Bot", system: "System" };
const CANAL: Record<string, string> = { whatsapp: "WhatsApp", native: "Site chat" };

const formatHora = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: "America/Campo_Grande", dateStyle: "short", timeStyle: "short" });

function describeConteudo(m: MensagemDoChat): string {
  if (m.deleted_at) return "<em>(message deleted)</em>";
  const texto = m.text ? escapeHtml(m.text).replace(/\n/g, "<br>") : "";
  const arquivo = m.media_key ? `<em>File: ${escapeHtml(m.media_name || m.type)}</em>` : "";
  return [arquivo, texto].filter(Boolean).join("<br>");
}

function buildLinha(m: MensagemDoChat): string {
  const autor = escapeHtml(m.sender_name || QUEM[m.sender] || m.sender);
  return `<p><strong>${autor}</strong> <small>${formatHora(m.created_at)}</small><br>${describeConteudo(m)}</p>`;
}

export function buildTranscricaoHtml(
  sessao: SessaoDoChat,
  mensagens: MensagemDoChat[],
  linkDaConversa?: string | null
) {
  const cliente = escapeHtml(sessao.client_name || sessao.client_phone || "Client");
  const link = linkDaConversa ? ` <a href="${escapeHtml(linkDaConversa)}">Open the conversation</a>` : "";
  const cabecalho =
    `<p><strong>Support chat</strong>: protocol ${escapeHtml(sessao.protocol)}, ` +
    `${escapeHtml(CANAL[sessao.channel] ?? sessao.channel)}, client ${cliente}.${link}</p>`;
  return `${cabecalho}<h3>Transcript</h3>${mensagens.map(buildLinha).join("")}`;
}
