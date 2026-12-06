/**
 * DAO of the map panel: the workspace entities and how many OPEN tickets
 * each one has. Data access only.
 *
 * The count comes from a `groupBy` per entity, not from a relation `_count`: with
 * `_count` Prisma builds a subquery per row, and there are hundreds of
 * entities on a screen that reloads by itself.
 */
import prisma from "@db";
import type { Prisma } from "@prisma/client";

/** Stages that do NOT count as an open ticket. */
const GRUPOS_ENCERRADOS = ["completed", "cancelled"];

export type EntidadeDoEspaco = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  legacyId: number | null;
  sacCode: number | null;
};

export function findEntidadesDoEspaco(workspaceId: string): Promise<EntidadeDoEspaco[]> {
  return prisma.entity.findMany({
    where: { workspaceId, deletedAt: null, isActive: true },
    select: { id: true, name: true, city: true, state: true, legacyId: true, sacCode: true },
    orderBy: { name: "asc" },
  });
}

const whereAberto = (workspaceId: string, extra: Prisma.IssueWhereInput = {}): Prisma.IssueWhereInput => ({
  workspaceId,
  deletedAt: null,
  isDraft: false,
  entityId: { not: null },
  state: { group: { notIn: GRUPOS_ENCERRADOS } },
  ...extra,
});

async function countPorEntidade(where: Prisma.IssueWhereInput): Promise<Map<string, number>> {
  const linhas = await prisma.issue.groupBy({ by: ["entityId"], where, _count: { _all: true } });
  return new Map(linhas.filter((l) => l.entityId).map((l) => [l.entityId!, l._count._all]));
}

export const countChamadosAbertos = (workspaceId: string) => countPorEntidade(whereAberto(workspaceId));

export const countChamadosUrgentes = (workspaceId: string) =>
  countPorEntidade(whereAberto(workspaceId, { priority: "urgent" }));
