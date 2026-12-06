/**
 * Closing the ticket ends the service conversation that opened it.
 *
 * The ticket can start from a chat conversation or from a call; when it
 * is completed or cancelled, the conversation must not be left forgotten open in the
 * service inbox. The one that ends it is the chat (message to the customer, WS,
 * satisfaction survey), so here we only notify through the internal route, with the
 * service secret. Which conversation belongs to the ticket is also something the chat knows.
 *
 * The notification never throws: the ticket has already changed stage when it goes out, and the chat
 * being down cannot undo that.
 */

import { CHAT_INTERNAL_URL } from "@modules/chat-chamado/anexos";
import { readServiceToken, SERVICE_TOKEN_HEADER } from "@utils/servico-interno";

const TIMEOUT_MS = 5_000;

/** Stage groups that close the ticket. */
export const GRUPOS_QUE_FECHAM: ReadonlySet<string> = new Set(["completed", "cancelled"]);

export type ChamadoQueMudouDeEtapa = {
  issueId: string;
  /** Group of the stage the ticket entered. */
  grupo: string;
  /** `null` when whoever acted was the customer, through the portal. */
  autorId: string | null;
};

type Opcoes = { chatUrl?: string; token?: string | undefined; buscar?: typeof fetch };

export async function sendChamadoFechadoAoChat(
  { issueId, grupo, autorId }: ChamadoQueMudouDeEtapa,
  opcoes: Opcoes = {}
): Promise<void> {
  const { chatUrl = CHAT_INTERNAL_URL, token = readServiceToken(), buscar = fetch } = opcoes;
  if (!token || !GRUPOS_QUE_FECHAM.has(grupo)) return;

  await buscar(`${chatUrl}/internal/chamados/${encodeURIComponent(issueId)}/fechado/`, {
    method: "POST",
    headers: { "content-type": "application/json", [SERVICE_TOKEN_HEADER]: token },
    body: JSON.stringify({ grupo, closed_by: autorId }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((e) => console.error("[sendChamadoFechadoAoChat]", e));
}
