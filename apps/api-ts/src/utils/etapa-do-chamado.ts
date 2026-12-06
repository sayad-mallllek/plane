/**
 * What accompanies a ticket's stage change, whether it comes from the board,
 * triage, bulk edit or the portal: the originating request moves along
 * (`@utils/atendimento-da-solicitacao`) and, when the ticket closes, the
 * service conversation that opened it is closed (`@utils/conversa-do-chamado`).
 *
 * A single point, so that a new way of changing stage does not forget one of the two.
 */

import { acompanharSolicitacao } from "@utils/atendimento-da-solicitacao";
import { sendChamadoFechadoAoChat } from "@utils/conversa-do-chamado";

export type EtapaAlterada = Parameters<typeof acompanharSolicitacao>[0];

export async function onEtapaDoChamadoAlterada(entrada: EtapaAlterada): Promise<void> {
  // The notice to the chat never throws; the request keeps the previous behavior.
  await sendChamadoFechadoAoChat(entrada);
  await acompanharSolicitacao(entrada);
}
