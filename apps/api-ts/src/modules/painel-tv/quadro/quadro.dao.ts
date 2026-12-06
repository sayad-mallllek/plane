/**
 * DAO of the TV panels board: the tickets of the stages the columns
 * ask for. Data access only; whoever decides the column of each ticket is
 * `quadro/colunas.ts`.
 */
import prisma from "@db";
import type { Prisma } from "@prisma/client";
import { SELECT_CHAMADO_DO_RELATORIO } from "@modules/reports/comum/chamado-do-relatorio";

/** The system icon (`icon_prop`) is what the TV shows large on each card. */
export const SELECT_CHAMADO_DO_PAINEL = {
  ...SELECT_CHAMADO_DO_RELATORIO,
  project: { select: { name: true, identifier: true, iconProp: true } },
  assignees: { where: { deletedAt: null }, select: { assigneeId: true } },
} satisfies Prisma.IssueSelect;

export type ChamadoDoPainel = Prisma.IssueGetPayload<{ select: typeof SELECT_CHAMADO_DO_PAINEL }>;

/** Safety cap: no panel draws 5 thousand cards, and the count is per column. */
const LIMITE = 5000;

export async function findChamadosDoQuadro(
  where: Prisma.IssueWhereInput,
  etapas: string[],
  concluidosDesde: Date | null
): Promise<ChamadoDoPainel[]> {
  const doPeriodo: Prisma.IssueWhereInput =
    concluidosDesde === null ? {} : { OR: [{ completedAt: null }, { completedAt: { gte: concluidosDesde } }] };
  return prisma.issue.findMany({
    where: { ...where, state: { name: { in: etapas } }, ...doPeriodo },
    select: SELECT_CHAMADO_DO_PAINEL,
    orderBy: { createdAt: "asc" },
    take: LIMITE,
  });
}
