/**
 * DAO of ticket movement: only reads the milestones the rule compares. Every
 * decision lives in `movimentacao.rules.ts`.
 *
 * The last stage change comes from the history (`issue_activities`, field
 * "state"), which the PATCH and the bulk action record on every change.
 */
import prisma from "@db";
import type { MarcosDaMovimentacao } from "@modules/issue/movimentacao.rules";

const MAIS_RECENTE = { orderBy: { createdAt: "desc" }, select: { createdAt: true } } as const;

export async function findMarcosDaMovimentacao(issueId: string, userId: string): Promise<MarcosDaMovimentacao | null> {
  const [chamado, mudanca, comentario] = await Promise.all([
    prisma.issue.findFirst({ where: { id: issueId }, select: { createdAt: true } }),
    prisma.issueActivity.findFirst({ where: { issueId, field: "state", deletedAt: null }, ...MAIS_RECENTE }),
    prisma.issueComment.findFirst({ where: { issueId, actorId: userId, deletedAt: null }, ...MAIS_RECENTE }),
  ]);
  if (!chamado) return null;
  return {
    criadoEm: chamado.createdAt,
    ultimaMudancaDeEtapaEm: mudanca?.createdAt ?? null,
    ultimoComentarioDoUsuarioEm: comentario?.createdAt ?? null,
  };
}
