/**
 * Query pieces for the after-service follow-up, composed per filter. Pure (does not import
 * `@db`): the DAO runs them, the unit test checks the shape.
 *
 * The queue has two origins (ticket and visit) with the same set of filters; each
 * filter becomes one piece per origin and the final `AND` joins what came.
 */
import type { Prisma } from "@prisma/client";
import { POS_ORIGEM, POS_SITUACAO, type PosSituacao } from "@modules/pos-atendimento/pos-atendimento.codes";
import type { FilaFiltros, RelatorioFiltros } from "@modules/pos-atendimento/pos-atendimento.rules";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";

/** Who is asking: the workspace and the systems they take part in (scope of tickets). */
export type PosEscopo = { workspaceId: string; projectIds: string[] };

type Periodo = { gte?: Date; lte?: Date };

const buildPeriodo = (filtros: { desde?: Date; ate?: Date }): Periodo | undefined => {
  if (!filtros.desde && !filtros.ate) return undefined;
  return { ...(filtros.desde ? { gte: filtros.desde } : {}), ...(filtros.ate ? { lte: filtros.ate } : {}) };
};

const compact = <T>(partes: (T | undefined)[]): T[] => partes.filter((p): p is T => p !== undefined);

// ── Ticket ──────────────────────────────────────────────────────────────────

// Pending = completed and without follow-up. In the other tabs the follow-up already exists and counts even
// if the ticket was reopened afterwards.
const ISSUE_POR_SITUACAO: Record<PosSituacao, Prisma.IssueWhereInput[]> = {
  [POS_SITUACAO.PENDENTE_POS]: [{ state: { group: "completed" } }, { posAtendimento: { is: null } }],
  [POS_SITUACAO.PENDENTE_VERIFICACAO]: [{ posAtendimento: { is: { verifiedAt: null } } }],
  [POS_SITUACAO.VERIFICADO]: [{ posAtendimento: { is: { verifiedAt: { not: null } } } }],
};

/** Sistema pedido fora do alcance da pessoa vira lista vazia, nunca vazamento. */
const buildIssueProjetos = (escopo: PosEscopo, projectId?: string): Prisma.IssueWhereInput => ({
  projectId: { in: projectId ? escopo.projectIds.filter((id) => id === projectId) : escopo.projectIds },
});

const buildIssuePeriodo = (periodo?: Periodo): Prisma.IssueWhereInput | undefined =>
  periodo && { OR: [{ completedAt: periodo }, { completedAt: null, updatedAt: periodo }] };

export function buildIssueWhere(escopo: PosEscopo, filtros: FilaFiltros): Prisma.IssueWhereInput {
  return {
    workspaceId: escopo.workspaceId,
    deletedAt: null,
    isDraft: false,
    AND: compact<Prisma.IssueWhereInput>([
      ...ISSUE_POR_SITUACAO[filtros.situacao],
      buildIssueProjetos(escopo, filtros.projectId),
      filtros.entityId ? { entityId: filtros.entityId } : undefined,
      filtros.responsavelId
        ? { assignees: { some: { assigneeId: filtros.responsavelId, deletedAt: null } } }
        : undefined,
      buildIssuePeriodo(buildPeriodo(filtros)),
    ]),
  };
}

// ── Visita ───────────────────────────────────────────────────────────────────

const VISIT_POR_SITUACAO: Record<PosSituacao, Prisma.TechnicalVisitWhereInput[]> = {
  [POS_SITUACAO.PENDENTE_POS]: [{ status: VISIT_STATUS.CONCLUIDA }, { posAtendimento: { is: null } }],
  [POS_SITUACAO.PENDENTE_VERIFICACAO]: [{ posAtendimento: { is: { verifiedAt: null } } }],
  [POS_SITUACAO.VERIFICADO]: [{ posAtendimento: { is: { verifiedAt: { not: null } } } }],
};

const buildVisitPeriodo = (periodo?: Periodo): Prisma.TechnicalVisitWhereInput | undefined =>
  periodo && { OR: [{ finishedAt: periodo }, { finishedAt: null, updatedAt: periodo }] };

/** A visit belongs to the whole workspace (participants see them all), so it is not scoped by the person's systems. */
export function buildVisitWhere(escopo: PosEscopo, filtros: FilaFiltros): Prisma.TechnicalVisitWhereInput {
  return {
    workspaceId: escopo.workspaceId,
    deletedAt: null,
    AND: compact<Prisma.TechnicalVisitWhereInput>([
      ...VISIT_POR_SITUACAO[filtros.situacao],
      filtros.projectId ? { projectIds: { array_contains: [filtros.projectId] } } : undefined,
      filtros.entityId ? { entityId: filtros.entityId } : undefined,
      filtros.responsavelId
        ? { OR: [{ technicianId: filtros.responsavelId }, { technician2Id: filtros.responsavelId }] }
        : undefined,
      buildVisitPeriodo(buildPeriodo(filtros)),
    ]),
  };
}

// ── Report ────────────────────────────────────────────────────────────────

const POS_POR_ORIGEM: Record<RelatorioFiltros["origem"], Prisma.PosAtendimentoWhereInput | undefined> = {
  all: undefined,
  [POS_ORIGEM.CHAMADO]: { issueId: { not: null } },
  [POS_ORIGEM.VISITA]: { visitId: { not: null } },
};

/**
 * Follow-ups in the report: the period is the day the contact was made. A deleted ticket
 * or one outside the person's systems is excluded; a deleted visit is too.
 */
export function buildRelatorioWhere(escopo: PosEscopo, filtros: RelatorioFiltros): Prisma.PosAtendimentoWhereInput {
  const periodo = buildPeriodo(filtros);
  return {
    workspaceId: escopo.workspaceId,
    AND: compact<Prisma.PosAtendimentoWhereInput>([
      {
        OR: [
          { issue: { is: { deletedAt: null, projectId: { in: escopo.projectIds } } } },
          { visit: { is: { deletedAt: null } } },
        ],
      },
      POS_POR_ORIGEM[filtros.origem],
      periodo ? { recordedAt: periodo } : undefined,
      filtros.classificacao !== undefined ? { classificacao: filtros.classificacao } : undefined,
      filtros.projectId
        ? {
            OR: [
              { issue: { is: { projectId: filtros.projectId } } },
              { visit: { is: { projectIds: { array_contains: [filtros.projectId] } } } },
            ],
          }
        : undefined,
      filtros.entityId
        ? { OR: [{ issue: { is: { entityId: filtros.entityId } } }, { visit: { is: { entityId: filtros.entityId } } }] }
        : undefined,
    ]),
  };
}
