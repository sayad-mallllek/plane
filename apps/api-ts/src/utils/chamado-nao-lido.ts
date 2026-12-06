/**
 * Unread marker of the ticket, per user.
 *
 * The marker is a row in `issue_unreads` (ticket × user): it exists as long as the
 * ASSIGNEE has not opened the ticket after the last relevant change made by
 * another person. Relevant means a new comment, a stage change or an assignee
 * change; title, due date and the rest do not light anything.
 *
 * It does not reuse `notifications` on purpose: the bell is only written for a stage
 * change, and marking notifications as read when opening the ticket would change
 * the bell's behavior.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@db";

type Cliente = Prisma.TransactionClient | typeof prisma;

export type AlteracaoRelevante = { issueId: string; actorId: string | null };

/**
 * Lights the marker for every current assignee, except whoever made the change. Whoever
 * stopped being an assignee loses the marker: it only exists for whoever has to act.
 */
export async function markChamadoNaoLido(
  { issueId, actorId }: AlteracaoRelevante,
  cliente: Cliente = prisma
): Promise<void> {
  const responsaveis = (
    await cliente.issueAssignee.findMany({ where: { issueId, deletedAt: null }, select: { assigneeId: true } })
  ).map((r) => r.assigneeId);
  const destinatarios = responsaveis.filter((id) => id !== actorId);

  await cliente.issueUnread.deleteMany({ where: { issueId, userId: { notIn: responsaveis } } });
  if (!destinatarios.length) return;
  await cliente.issueUnread.createMany({
    data: destinatarios.map((userId) => ({ issueId, userId })),
    skipDuplicates: true,
  });
}

/** Opening the detail clears the marker of whoever opened it. */
export async function markChamadoLido(issueId: string, userId: string): Promise<void> {
  await prisma.issueUnread.deleteMany({ where: { issueId, userId } });
}

/** "Unread" filter for the `where` of `issue.findMany`. */
export const whereNaoLidoPor = (userId: string) => ({ unreads: { some: { userId } } });

/** Which of these tickets are unread for the user. */
async function findNaoLidos(userId: string, issueIds: string[]): Promise<Set<string>> {
  if (!issueIds.length) return new Set();
  const linhas = await prisma.issueUnread.findMany({
    where: { userId, issueId: { in: issueIds } },
    select: { issueId: true },
  });
  return new Set(linhas.map((l) => l.issueId));
}

/**
 * Stamps `isUnread` on each ticket (read by `serializeIssue`). One query
 * for the whole page, not one per ticket.
 */
export async function withNaoLido<T extends { id: string }>(
  userId: string,
  chamados: T[]
): Promise<(T & { isUnread: boolean })[]> {
  const naoLidos = await findNaoLidos(
    userId,
    chamados.map((c) => c.id)
  );
  return chamados.map((c) => ({ ...c, isUnread: naoLidos.has(c.id) }));
}
