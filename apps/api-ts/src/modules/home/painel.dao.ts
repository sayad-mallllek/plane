/**
 * DAO of the home page panel: data access only. Every rule (window,
 * ranking, event type) lives in `painel.rules.ts` and orchestration in
 * `painel.service.ts`.
 *
 * "User's" always means assignee OR creator (`chamadosDaPessoa`), in a
 * single definition, so the series, the systems and the activity count the same thing.
 */
import prisma from "@db";
import { Prisma } from "@prisma/client";
import type { ContagemPorDia, ContagemPorPessoa, Janela } from "@modules/home/painel.rules";
import { readTransitionRules, resolveProjectMember, resolveWorkspaceRole } from "@utils/permission-checks";
import type { EffectiveRole } from "@utils/permissions";
import { FUSO } from "@utils/prazo";

export type EscopoDaPessoa = { workspaceId: string; userId: string };

const GRUPOS_ABERTOS = ["backlog", "unstarted", "started", "triage"];

const SELECT_PESSOA = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  displayName: true,
  avatar: true,
  avatarUrl: true,
} as const;

const SELECT_CHAMADO = {
  id: true,
  name: true,
  projectId: true,
  sequenceId: true,
  ticketSequence: true,
  ticketYear: true,
  project: { select: { identifier: true, name: true } },
} as const;

export type ChamadoResumido = Prisma.IssueGetPayload<{ select: typeof SELECT_CHAMADO }>;

const baseDoEspaco = (workspaceId: string) =>
  ({ workspaceId, deletedAt: null, isDraft: false, archivedAt: null }) satisfies Prisma.IssueWhereInput;

const doResponsavel = (userId: string) => ({ assignees: { some: { assigneeId: userId, deletedAt: null } } });

const chamadosDaPessoa = ({ workspaceId, userId }: EscopoDaPessoa): Prisma.IssueWhereInput => ({
  ...baseDoEspaco(workspaceId),
  OR: [{ createdById: userId }, doResponsavel(userId)],
});

/** Truly closed: in a completion stage and has the date recorded. */
const encerradosNa = (janela: Janela): Prisma.IssueWhereInput => ({
  state: { group: "completed" },
  completedAt: { gte: janela.inicio, lte: janela.fim },
});

/** The same cut as `chamadosDaPessoa`, in SQL, for the per-day counts. */
const sqlDaPessoa = ({ workspaceId, userId }: EscopoDaPessoa) => Prisma.sql`
  i.workspace_id = ${workspaceId}::uuid AND i.deleted_at IS NULL AND i.is_draft = false AND i.archived_at IS NULL
  AND (i.created_by_id = ${userId}::uuid OR EXISTS (
    SELECT 1 FROM issue_assignees a WHERE a.issue_id = i.id AND a.assignee_id = ${userId}::uuid AND a.deleted_at IS NULL
  ))`;

/** `YYYY-MM-DD` in the office time zone; the columns are `timestamp` stored in UTC. */
const diaLocal = (coluna: Prisma.Sql) =>
  Prisma.sql`to_char((${coluna} AT TIME ZONE 'UTC') AT TIME ZONE ${FUSO}, 'YYYY-MM-DD')`;

const toContagens = (linhas: { dia: string; total: number | bigint }[]): ContagemPorDia[] =>
  linhas.map((l) => ({ dia: l.dia, total: Number(l.total) }));

export const painelDao = {
  countAbertosPorDia: async (escopo: EscopoDaPessoa, janela: Janela): Promise<ContagemPorDia[]> =>
    toContagens(
      await prisma.$queryRaw<{ dia: string; total: bigint }[]>`
        SELECT ${diaLocal(Prisma.sql`i.created_at`)} AS dia, COUNT(*) AS total
        FROM issues i
        WHERE ${sqlDaPessoa(escopo)} AND i.created_at >= ${janela.inicio} AND i.created_at <= ${janela.fim}
        GROUP BY 1`
    ),

  countEncerradosPorDia: async (escopo: EscopoDaPessoa, janela: Janela): Promise<ContagemPorDia[]> =>
    toContagens(
      await prisma.$queryRaw<{ dia: string; total: bigint }[]>`
        SELECT ${diaLocal(Prisma.sql`i.completed_at`)} AS dia, COUNT(*) AS total
        FROM issues i JOIN states s ON s.id = i.state_id AND s."group" = 'completed'
        WHERE ${sqlDaPessoa(escopo)} AND i.completed_at >= ${janela.inicio} AND i.completed_at <= ${janela.fim}
        GROUP BY 1`
    ),

  findTarefas: ({ workspaceId, userId }: EscopoDaPessoa, limite: number) =>
    prisma.issue.findMany({
      where: {
        ...baseDoEspaco(workspaceId),
        ...doResponsavel(userId),
        state: { group: { in: GRUPOS_ABERTOS } },
        targetDate: { not: null },
      },
      orderBy: [{ targetDate: "asc" }, { id: "asc" }],
      take: limite,
      select: {
        ...SELECT_CHAMADO,
        createdById: true,
        priority: true,
        targetDate: true,
        entity: { select: { name: true } },
        state: { select: { name: true, group: true } },
      },
    }),

  /** First completion stage of each system, where the task checkbox sends the ticket. */
  findEtapasDeConclusao: (projectIds: string[]) =>
    prisma.state.findMany({
      where: { projectId: { in: projectIds }, group: "completed", deletedAt: null },
      orderBy: { sequence: "asc" },
      select: { id: true, projectId: true, name: true, group: true },
    }),

  /**
   * The person's role in the system, with their exceptions: the same one the ticket
   * PATCH resolves. Whoever does not take part in the system has no role there (`null`).
   */
  findFuncaoNoSistema: ({ workspaceId, userId }: EscopoDaPessoa, projectId: string): Promise<EffectiveRole | null> =>
    resolveProjectMember(workspaceId, projectId, userId).then(
      (r) => r.role,
      (erro: { status?: number }) => (erro?.status ? null : Promise.reject(erro))
    ),

  findFuncaoNoEspaco: ({ workspaceId, userId }: EscopoDaPessoa) => resolveWorkspaceRole(workspaceId, userId),

  readRegrasDeTransicao: (funcao: EffectiveRole) => readTransitionRules(funcao),

  /** Active workspace systems, to know whether the person works on all of them. */
  countSistemasAtivos: (workspaceId: string) =>
    prisma.project.count({ where: { workspaceId, deletedAt: null, archivedAt: null } }),

  /**
   * Tickets moved in the period per person, across the whole workspace: stage
   * changed (`state` trail) or comment. The same ticket counts once.
   */
  countMovimentadosPorPessoa: async (workspaceId: string, janela: Janela): Promise<ContagemPorPessoa[]> => {
    const linhas = await prisma.$queryRaw<{ pessoa_id: string; total: bigint }[]>`
      SELECT m.actor_id AS pessoa_id, COUNT(DISTINCT m.issue_id) AS total
      FROM (
        SELECT a.actor_id, a.issue_id FROM issue_activities a
        WHERE a.workspace_id = ${workspaceId}::uuid AND a.field = 'state' AND a.deleted_at IS NULL
          AND a.created_at >= ${janela.inicio} AND a.created_at <= ${janela.fim}
        UNION ALL
        SELECT c.actor_id, c.issue_id FROM issue_comments c
        WHERE c.workspace_id = ${workspaceId}::uuid AND c.deleted_at IS NULL
          AND c.created_at >= ${janela.inicio} AND c.created_at <= ${janela.fim}
      ) m
      JOIN issues i ON i.id = m.issue_id AND i.deleted_at IS NULL AND i.is_draft = false AND i.archived_at IS NULL
      JOIN users u ON u.id = m.actor_id AND u.is_bot_user = false
      GROUP BY m.actor_id`;
    return linhas.map((l) => ({ pessoaId: l.pessoa_id, total: Number(l.total) }));
  },

  countComentariosDaPessoa: ({ workspaceId, userId }: EscopoDaPessoa, janela: Janela) =>
    prisma.issueComment.count({
      where: {
        workspaceId,
        actorId: userId,
        deletedAt: null,
        createdAt: { gte: janela.inicio, lte: janela.fim },
        issue: baseDoEspaco(workspaceId),
      },
    }),

  countEmAberto: ({ workspaceId, userId }: EscopoDaPessoa) =>
    prisma.issue.count({
      where: { ...baseDoEspaco(workspaceId), ...doResponsavel(userId), state: { group: { in: GRUPOS_ABERTOS } } },
    }),

  /** Closed in the period per assignee, across the whole workspace: the base of the ranking. */
  countEncerradosPorPessoa: async (workspaceId: string, janela: Janela): Promise<ContagemPorPessoa[]> => {
    const grupos = await prisma.issueAssignee.groupBy({
      by: ["assigneeId"],
      where: {
        deletedAt: null,
        assignee: { isBotUser: false },
        issue: { ...baseDoEspaco(workspaceId), ...encerradosNa(janela) },
      },
      _count: { issueId: true },
    });
    return grupos.map((g) => ({ pessoaId: g.assigneeId, total: g._count.issueId }));
  },

  avgHorasDeResolucao: async ({ workspaceId, userId }: EscopoDaPessoa, janela: Janela): Promise<number | null> => {
    const [linha] = await prisma.$queryRaw<{ horas: number | null }[]>`
      SELECT AVG(EXTRACT(EPOCH FROM (i.completed_at - i.created_at))) / 3600 AS horas
      FROM issues i JOIN states s ON s.id = i.state_id AND s."group" = 'completed'
      WHERE i.workspace_id = ${workspaceId}::uuid AND i.deleted_at IS NULL AND i.is_draft = false
        AND i.completed_at >= ${janela.inicio} AND i.completed_at <= ${janela.fim}
        AND EXISTS (
          SELECT 1 FROM issue_assignees a
          WHERE a.issue_id = i.id AND a.assignee_id = ${userId}::uuid AND a.deleted_at IS NULL
        )`;
    return linha?.horas === null || linha?.horas === undefined ? null : Number(linha.horas);
  },

  countAbertosPorSistema: (escopo: EscopoDaPessoa, janela: Janela) =>
    prisma.issue.groupBy({
      by: ["projectId"],
      where: { ...chamadosDaPessoa(escopo), createdAt: { gte: janela.inicio, lte: janela.fim } },
      _count: { id: true },
    }),

  findProjetos: (ids: string[]) =>
    prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, identifier: true } }),

  findPessoa: (userId: string) => prisma.user.findUnique({ where: { id: userId }, select: SELECT_PESSOA }),

  findVinculoNoEspaco: ({ workspaceId, userId }: EscopoDaPessoa) =>
    prisma.workspaceMember.findFirst({
      where: { workspaceId, memberId: userId, deletedAt: null },
      select: { createdAt: true, role: true, companyRole: true, workflowRole: { select: { name: true } } },
    }),

  findSistemasDaPessoa: ({ workspaceId, userId }: EscopoDaPessoa) =>
    prisma.projectMember.findMany({
      where: {
        workspaceId,
        memberId: userId,
        isActive: true,
        deletedAt: null,
        project: { deletedAt: null, archivedAt: null },
      },
      select: { project: { select: { id: true, name: true, identifier: true } } },
      orderBy: { project: { name: "asc" } },
    }),

  /** Last login recorded in the LGPD trail (login is audited in the person's first workspace). */
  findUltimoLogin: async (userId: string) =>
    (
      await prisma.auditLog.findFirst({
        where: { actorId: userId, action: "login" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      })
    )?.createdAt ?? null,

  findTrilhaDaPessoa: ({ workspaceId, userId }: EscopoDaPessoa, campos: string[], limite: number) =>
    prisma.issueActivity.findMany({
      where: { workspaceId, actorId: userId, deletedAt: null, field: { in: campos }, issue: baseDoEspaco(workspaceId) },
      orderBy: { createdAt: "desc" },
      take: limite,
      select: {
        id: true,
        createdAt: true,
        field: true,
        verb: true,
        newValue: true,
        projectId: true,
        issue: { select: SELECT_CHAMADO },
      },
    }),

  findComentariosDaPessoa: ({ workspaceId, userId }: EscopoDaPessoa, limite: number) =>
    prisma.issueComment.findMany({
      where: { workspaceId, actorId: userId, deletedAt: null, issue: baseDoEspaco(workspaceId) },
      orderBy: { createdAt: "desc" },
      take: limite,
      select: {
        id: true,
        createdAt: true,
        commentStripped: true,
        commentHtml: true,
        issue: { select: SELECT_CHAMADO },
      },
    }),

  /** Stage group by (system, name): the trail stores the stage NAME, not the id. */
  findGruposDasEtapas: (projectIds: string[], nomes: string[]) =>
    prisma.state.findMany({
      where: { projectId: { in: projectIds }, name: { in: nomes }, deletedAt: null },
      select: { projectId: true, name: true, group: true },
    }),
};

export type PainelDao = typeof painelDao;
