/**
 * Link between the conversation and the ticket opened from it.
 *
 * The ticket is born in api-ts (`POST .../inbox-issues/from-chat/`), which stores
 * `external_source = "chat"` and `external_id = <session id>` on the ticket
 * itself. Here the session only keeps the shortcut (id, system and code SIA-42) for
 * the list, the conversation and printing, and only accepts a ticket that points to it:
 * without this check any agent could hang any ticket on
 * any conversation.
 */

import prisma from "@db";
import { CAUSA_DO_FIM } from "@/ciclo-de-vida/abandono";
import { closeAtendimento } from "@/ciclo-de-vida/encerrar";
import { persistAndBroadcast } from "@/messages";
import { sendToWorkspace } from "@/ws/hub";

type Chamado = { id: string; projectId: string; label: string };

async function findChamadoDaSessao(sessionId: string, issueId: string): Promise<Chamado | null> {
  const linhas = (await prisma.$queryRaw`
    SELECT i.id::text AS id, i.project_id::text AS "projectId", p.identifier || '-' || i.sequence_id AS label
      FROM issues i JOIN projects p ON p.id = i.project_id
     WHERE i.id::text = ${issueId} AND i.deleted_at IS NULL
       AND i.external_source = 'chat' AND i.external_id = ${sessionId}
     LIMIT 1`) as Chamado[];
  return linhas[0] ?? null;
}

export async function linkChamado(sessionId: string, issueId: string) {
  const chamado = await findChamadoDaSessao(sessionId, issueId);
  if (!chamado) return null;
  const sessao = await prisma.chatSession.update({
    where: { id: sessionId },
    data: { issueId: chamado.id, issueProjectId: chamado.projectId, issueLabel: chamado.label },
  });
  await persistAndBroadcast({
    sessionId,
    sender: "system",
    type: "event",
    text: `Ticket ${chamado.label} opened from this conversation.`,
  });
  sendToWorkspace(sessao.workspaceId, { type: "session.activity", session_id: sessionId });
  return sessao;
}

// ── Chamado fechado encerra o atendimento ─────────────────────────────────────

/** Stage groups that close the ticket, with the notice the conversation receives. */
const AVISO_DO_FECHAMENTO: Record<string, (label: string) => string> = {
  completed: (label) => `Ticket ${label} completed.`,
  cancelled: (label) => `Ticket ${label} cancelled.`,
};

export type ChamadoFechado = {
  issueId: string;
  /** Group of the stage the ticket entered (`completed`, `cancelled`, …). */
  grupo: string;
  /** Who closed the ticket; null when it was the customer, via the portal. */
  closedById: string | null;
};

type ConversaAberta = { id: string; label: string };

/**
 * The conversations still open that originated the ticket: the chat one (the ticket
 * points to it in `external_id`, and it keeps the shortcut in `issue_id`) and the
 * call (`chat_ligacoes.ticket_id`).
 */
const findConversasAbertasDoChamado = (issueId: string) =>
  prisma.$queryRaw`
    SELECT s.id::text AS id, p.identifier || '-' || i.sequence_id AS label
      FROM issues i
      JOIN projects p ON p.id = i.project_id
      JOIN chat_sessions s ON s.status <> 'closed' AND (
             s.issue_id = i.id
          OR (i.external_source = 'chat' AND s.id::text = i.external_id)
          OR s.id IN (SELECT l.session_id FROM chat_ligacoes l WHERE l.ticket_id = i.id))
     WHERE i.id::text = ${issueId}` as Promise<ConversaAberta[]>;

/**
 * Closing the ticket ends the conversation that opened it: the customer learns
 * that the ticket is over and the conversation is not forgotten in the inbox. Returns
 * how many conversations were closed.
 */
export async function closeConversasDoChamado({ issueId, grupo, closedById }: ChamadoFechado): Promise<number> {
  const buildAviso = AVISO_DO_FECHAMENTO[grupo];
  if (!buildAviso) return 0;
  const conversas = await findConversasAbertasDoChamado(issueId);
  await Promise.all(
    conversas.map(async (conversa) => {
      await persistAndBroadcast({
        sessionId: conversa.id,
        sender: "system",
        type: "event",
        text: buildAviso(conversa.label),
      });
      await closeAtendimento({ sessionId: conversa.id, causa: CAUSA_DO_FIM.CHAMADO, closedById });
    })
  );
  return conversas.length;
}
