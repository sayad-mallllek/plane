import Elysia from "elysia";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { paginate } from "@utils/pagination";
import { getWorkspaceOrFail, getProjectOrFail } from "@utils/workspace";
import { EProjectAction, requireProjectAction } from "@utils/permission-checks";
import { applyIssueFilters, normalizeFilters, restringirAoGrupo } from "@utils/filters";
import { resolverOrdenacao } from "@utils/issue-order";
import { dateOnly, isoDate, ISSUE_INCLUDE, serializeIssue } from "@utils/serialize";

// ── Count / distribution helpers ──────────────────────────────────────────────

const STATE_GROUPS = ["backlog", "unstarted", "started", "completed", "cancelled"] as const;
type TStateGroup = (typeof STATE_GROUPS)[number];

/** A ticket without a stage falls into "backlog" — same convention as the modules module. */
const normalizarGrupo = (grupo?: string | null): TStateGroup =>
  STATE_GROUPS.includes(grupo as TStateGroup) ? (grupo as TStateGroup) : "backlog";

/**
 * "Live" cycle links. Besides the link not being in the trash, the ticket
 * must be out of the trash, not archived and not a draft: it is the same
 * rule as the legacy `issue_objects`. Without it the progress numbers do not
 * match what the cycle board shows.
 */
const vinculosVivosWhere = (cycleIds: string[]) => ({
  cycleId: { in: cycleIds },
  deletedAt: null,
  issue: { deletedAt: null, archivedAt: null, isDraft: false },
});

type TContagemPorEtapa = Record<TStateGroup, number> & { total: number };

const contadoresZerados = (): TContagemPorEtapa => ({
  backlog: 0,
  unstarted: 0,
  started: 0,
  completed: 0,
  cancelled: 0,
  total: 0,
});

/**
 * `EstimatePoint.value` is free text: a numeric scale stores "2", but a
 * category scale stores "High". Only what converts to a number enters the
 * sum — the rest counts as zero, as in the legacy system.
 */
export function valorDoPonto(valor?: string | null): number {
  const texto = (valor ?? "").trim();
  if (!texto) return 0;
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : 0;
}

/**
 * Everything the cycle list needs to know about the linked tickets:
 * how many there are per stage, how many estimate points they add up to per stage and who the
 * assignees are (for the card avatars).
 */
type TResumoCiclo = {
  chamados: TContagemPorEtapa;
  pontos: TContagemPorEtapa;
  responsaveis: string[];
};

const resumoZerado = (): TResumoCiclo => ({
  chamados: contadoresZerados(),
  pontos: contadoresZerados(),
  responsaveis: [],
});

/**
 * Summarizes the tickets of several cycles at once. Takes a list so that the
 * listing does not fall into N+1 (one query per cycle).
 */
async function resumirCiclos(cycleIds: string[]): Promise<Map<string, TResumoCiclo>> {
  const mapa = new Map<string, TResumoCiclo>(cycleIds.map((id) => [id, resumoZerado()]));
  if (!cycleIds.length) return mapa;

  const vinculos = await prisma.cycleIssue.findMany({
    where: vinculosVivosWhere(cycleIds),
    select: {
      cycleId: true,
      issue: {
        select: {
          state: { select: { group: true } },
          estimatePoint: { select: { value: true } },
          assignees: { where: { deletedAt: null }, select: { assigneeId: true } },
        },
      },
    },
  });

  const responsaveisPorCiclo = new Map<string, Set<string>>(cycleIds.map((id) => [id, new Set<string>()]));

  for (const vinculo of vinculos) {
    const resumo = mapa.get(vinculo.cycleId);
    if (!resumo) continue;

    const grupo = normalizarGrupo(vinculo.issue.state?.group);
    const pontos = valorDoPonto(vinculo.issue.estimatePoint?.value);

    resumo.chamados.total++;
    resumo.chamados[grupo]++;
    resumo.pontos.total += pontos;
    resumo.pontos[grupo] += pontos;

    const responsaveis = responsaveisPorCiclo.get(vinculo.cycleId);
    for (const vinculoResponsavel of vinculo.issue.assignees) responsaveis?.add(vinculoResponsavel.assigneeId);
  }

  for (const [cycleId, responsaveis] of responsaveisPorCiclo) {
    const resumo = mapa.get(cycleId);
    if (resumo) resumo.responsaveis = [...responsaveis];
  }
  return mapa;
}

/** Ids of the cycles this user marked as favorites. */
async function favoritosDoUsuario(workspaceId: string, userId: string, cycleIds: string[]): Promise<Set<string>> {
  if (!cycleIds.length) return new Set();
  const favoritos = await prisma.userFavorite.findMany({
    where: { workspaceId, userId, entityType: "cycle", entityId: { in: cycleIds }, deletedAt: null },
    select: { entityId: true },
  });
  return new Set(favoritos.map((f) => f.entityId));
}

type TTipoAnalise = "issues" | "points";

/**
 * Each type of analysis names the same three numbers differently: ticket count
 * speaks in `*_issues`, estimate points in `*_estimates`. The map
 * avoids duplicating the accumulator just to swap the keys.
 */
const CHAVES_DISTRIBUICAO: Record<TTipoAnalise, { total: string; pendente: string; concluido: string }> = {
  issues: { total: "total_issues", pendente: "pending_issues", concluido: "completed_issues" },
  points: { total: "total_estimates", pendente: "pending_estimates", concluido: "completed_estimates" },
};

/**
 * Distribution accumulator. Assignee, label and stage add up exactly the
 * same thing changing only the key and the metadata — the factory avoids three nearly
 * identical loops. `peso` is 1 in the per-ticket analysis and the estimate
 * point value in the per-points analysis.
 */
function criarDistribuicao<TMeta extends object>(tipo: TTipoAnalise) {
  const chaves = CHAVES_DISTRIBUICAO[tipo];
  const baldes = new Map<string, { meta: TMeta; total: number; pendente: number; concluido: number }>();
  return {
    adicionar(chave: string, meta: TMeta, concluido: boolean, peso: number) {
      const balde = baldes.get(chave) ?? { meta, total: 0, pendente: 0, concluido: 0 };
      balde.total += peso;
      if (concluido) balde.concluido += peso;
      else balde.pendente += peso;
      baldes.set(chave, balde);
    },
    valores: () =>
      [...baldes.values()].map((balde) => ({
        ...balde.meta,
        [chaves.total]: balde.total,
        [chaves.pendente]: balde.pendente,
        [chaves.concluido]: balde.concluido,
      })),
  };
}

/** List with a null item when empty — it is the "None" bucket of the distribution. */
const ouNenhum = <T>(itens: T[]): (T | null)[] => (itens.length ? itens : [null]);

const DIA_MS = 24 * 60 * 60 * 1000;

/** Daily chart key ("2026-08-10"), always in UTC. */
const diaChave = (data: Date): string => data.toISOString().split("T")[0]!;

type TConclusao = { data: Date; peso: number };

/**
 * Burndown: for each day of the cycle, how much was still left (tickets or points).
 * Future days are `null` so the chart stops the line at today.
 *
 * A cycle without dates returns an empty chart instead of an error (the legacy system answered 400):
 * draft cycles have no dates and the analytics screen must not break.
 */
function montarGraficoConclusao(
  inicio: Date | null,
  fim: Date | null,
  conclusoes: TConclusao[],
  total: number,
): Record<string, number | null> {
  if (!inicio || !fim) return {};

  // Sorted to sweep with a single pointer; includes completions before the
  // cycle start, which already enter discounted on the first day.
  const concluidos = conclusoes
    .map((c) => ({ dia: diaChave(c.data), peso: c.peso }))
    .sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));
  const hoje = diaChave(new Date());
  const grafico: Record<string, number | null> = {};

  let ponteiro = 0;
  let acumulado = 0;
  for (let instante = inicio.getTime(); instante <= fim.getTime(); instante += DIA_MS) {
    const chave = diaChave(new Date(instante));
    while (ponteiro < concluidos.length && concluidos[ponteiro]!.dia <= chave) {
      acumulado += concluidos[ponteiro]!.peso;
      ponteiro++;
    }
    grafico[chave] = chave > hoje ? null : total - acumulado;
  }
  return grafico;
}

// ── Serialization (frontend `ICycle` contract) ────────────────────────────────

type TStatusCiclo = "draft" | "upcoming" | "current" | "completed";

/**
 * The cycle board separates current/upcoming/completed by `status`, but the database
 * column only stores "draft" — the dates rule. Without deriving it here, no
 * cycle shows up as "current" and the active cycle tab is always empty. The
 * order of the tests reproduces the legacy table, including the cases with only one
 * of the dates filled in (which remain drafts).
 */
function derivarStatus(inicio: Date | null, fim: Date | null): TStatusCiclo {
  const agora = Date.now();
  if (inicio && fim && inicio.getTime() <= agora && fim.getTime() >= agora) return "current";
  if (inicio && inicio.getTime() > agora) return "upcoming";
  if (fim && fim.getTime() < agora) return "completed";
  return "draft";
}

/** Progress numbers — the frontend `TProgressSnapshot`. */
function instantaneoDeProgresso(resumo: TResumoCiclo): Record<string, number> {
  return {
    total_issues: resumo.chamados.total,
    backlog_issues: resumo.chamados.backlog,
    unstarted_issues: resumo.chamados.unstarted,
    started_issues: resumo.chamados.started,
    completed_issues: resumo.chamados.completed,
    cancelled_issues: resumo.chamados.cancelled,

    total_estimate_points: resumo.pontos.total,
    backlog_estimate_points: resumo.pontos.backlog,
    unstarted_estimate_points: resumo.pontos.unstarted,
    started_estimate_points: resumo.pontos.started,
    completed_estimate_points: resumo.pontos.completed,
    cancelled_estimate_points: resumo.pontos.cancelled,
  };
}

/**
 * Converts the Prisma cycle (camelCase) to the frontend `ICycle` contract
 * (snake_case). EVERY cycle route goes through here — the frontend types the response
 * as `ICycle` and breaks with the raw Prisma object.
 */
function serializeCycle(cycle: any, resumo?: TResumoCiclo, favorito = false): Record<string, unknown> {
  const r = resumo ?? resumoZerado();
  return {
    id: cycle.id,
    name: cycle.name,
    description: cycle.description ?? "",

    start_date: dateOnly(cycle.startDate),
    end_date: dateOnly(cycle.endDate),
    status: derivarStatus(cycle.startDate ?? null, cycle.endDate ?? null),
    archived_at: isoDate(cycle.archivedAt),

    owned_by_id: cycle.ownedById,
    project_id: cycle.projectId,
    workspace_id: cycle.workspaceId,
    // The workspace listing already brings the project along; the project listing does not need it.
    project_detail: cycle.project
      ? { id: cycle.project.id, name: cycle.project.name, identifier: cycle.project.identifier }
      : { id: cycle.projectId },

    created_at: isoDate(cycle.createdAt),
    updated_at: isoDate(cycle.updatedAt),
    created_by: cycle.createdById ?? null,

    is_favorite: favorito,
    sort_order: 65535,
    view_props: { filters: {} },
    progress: [],
    progress_snapshot: null,
    version: 1,

    assignee_ids: r.responsaveis,

    ...instantaneoDeProgresso(r),
  };
}

/**
 * Serializes a batch of cycles resolving summary and favorites in bulk.
 * Exported because the workspace cycle listing (workspace module)
 * answers the same `ICycle[]` and must not diverge from this contract.
 */
export async function serializarCiclos(cycles: any[], workspaceId: string, userId: string) {
  const ids = cycles.map((c) => c.id);
  const [resumos, favoritos] = await Promise.all([resumirCiclos(ids), favoritosDoUsuario(workspaceId, userId, ids)]);
  return cycles.map((c) => serializeCycle(c, resumos.get(c.id), favoritos.has(c.id)));
}

const serializarCiclo = async (cycle: any, workspaceId: string, userId: string) =>
  (await serializarCiclos([cycle], workspaceId, userId))[0];

const serializeUserProperties = (props: any, cycleId: string, userId: string) => ({
  id: props?.id ?? null,
  cycle: cycleId,
  user: userId,
  filters: props?.filters ?? {},
  display_filters: props?.displayFilters ?? {},
  display_properties: props?.displayProperties ?? {},
  rich_filters: props?.richFilters ?? {},
});

// ── Cycle tickets (shared handlers) ───────────────────────────────────────────
//
// The frontend calls `cycle-issues/` (legacy name) and the API already exposed
// `issues/`. Both paths point to these handlers — nothing is duplicated.

/**
 * Groupings accepted by the cycle board. Each strategy knows how to list the
 * possible values and narrow the `where` to one of them. A grouping that is not
 * here falls back to the flat response — better than returning made-up groups.
 */
type TAgrupamento = {
  valores: (projectId: string) => Promise<(string | null)[]>;
  recorte: (where: any, valor: string | null, projectId: string) => Promise<any>;
};

const idsDosEstados = async (projectId: string, grupo?: string) =>
  (
    await prisma.state.findMany({
      where: { projectId, deletedAt: null, ...(grupo ? { group: grupo } : {}) },
      select: { id: true },
      orderBy: { sequence: "asc" },
    })
  ).map((s) => s.id);

const AGRUPAMENTOS: Record<string, TAgrupamento> = {
  state_id: {
    valores: (projectId) => idsDosEstados(projectId),
    recorte: async (where, valor) => ({ ...where, stateId: restringirAoGrupo(where.stateId, valor) }),
  },
  priority: {
    valores: async () => ["urgent", "high", "medium", "low", "none"],
    recorte: async (where, valor) => ({ ...where, priority: restringirAoGrupo(where.priority, valor) }),
  },
  state__group: {
    valores: async () => [...STATE_GROUPS, "triage"],
    recorte: async (where, valor, projectId) => ({
      ...where,
      stateId: restringirAoGrupo(where.stateId, await idsDosEstados(projectId, valor as string)),
    }),
  },
  created_by: {
    valores: async (projectId) =>
      (
        await prisma.issue.findMany({
          where: { projectId, deletedAt: null },
          select: { createdById: true },
          distinct: ["createdById"],
        })
      ).map((i) => i.createdById),
    recorte: async (where, valor) => ({ ...where, createdById: restringirAoGrupo(where.createdById, valor) }),
  },
};

async function listarChamadosDoCiclo({ params, user, query }: any) {
  const { slug, project_id, cycle_id } = params;
  const ws = await getWorkspaceOrFail(slug);
  await getProjectOrFail(ws.id, project_id, user.id);

  // Same cut as the project ticket listing: archived and draft have
  // their own screens and do not enter the cycle board.
  const where: any = {
    projectId: project_id,
    deletedAt: null,
    isDraft: false,
    archivedAt: null,
    cycleIssues: { some: { cycleId: cycle_id, deletedAt: null } },
  };
  await applyIssueFilters(where, normalizeFilters(query as Record<string, unknown>), { projectId: project_id });

  const orderBy = resolverOrdenacao(query.order_by, { createdAt: "desc" });
  const perPage = Number(query.per_page ?? 30);
  const agrupamento = AGRUPAMENTOS[query.group_by as string];

  if (!agrupamento) {
    return paginate({
      query: (skip, take) => prisma.issue.findMany({ where, skip, take, include: ISSUE_INCLUDE, orderBy }),
      count: () => prisma.issue.count({ where }),
      cursor: query.cursor as string | undefined,
      perPage,
      transform: (itens) => itens.map((i) => ({ ...serializeIssue(i), cycle_id })),
    });
  }

  const total_count = await prisma.issue.count({ where });
  const results: Record<string, unknown> = {};

  for (const valor of await agrupamento.valores(project_id)) {
    const recorte = await agrupamento.recorte(where, valor, project_id);
    const [chamados, quantidade] = await Promise.all([
      prisma.issue.findMany({ where: recorte, include: ISSUE_INCLUDE, orderBy, take: perPage }),
      prisma.issue.count({ where: recorte }),
    ]);
    results[valor ?? "none"] = {
      results: chamados.map((i) => ({ ...serializeIssue(i), cycle_id })),
      total_results: quantidade,
      next_cursor: `${perPage}:1:0`,
      prev_cursor: `${perPage}:0:1`,
      next_page_results: quantidade > perPage,
      prev_page_results: false,
    };
  }

  return {
    total_count,
    results,
    next_cursor: null,
    prev_cursor: null,
    next_page_results: false,
    prev_page_results: false,
  };
}

async function adicionarChamadosAoCiclo({ params, body, user, set }: any) {
  const { slug, project_id, cycle_id } = params;
  const ws = await getWorkspaceOrFail(slug);
  await getProjectOrFail(ws.id, project_id, user.id);
  await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

  const issueIds: string[] = (body as any)?.issues ?? [];
  if (!issueIds.length) {
    set.status = 400;
    return { detail: "Provide at least one ticket." };
  }

  const vinculos = await prisma.cycleIssue.findMany({
    where: { issueId: { in: issueIds }, projectId: project_id, deletedAt: null },
    select: { id: true, issueId: true, cycleId: true },
  });

  // A ticket belongs to a single cycle — the frontend keeps a singular `cycle_id`.
  // Links to other cycles are removed when the ticket is moved to this one.
  const deOutrosCiclos = vinculos.filter((v) => v.cycleId !== cycle_id);
  const jaNoCiclo = new Set(vinculos.filter((v) => v.cycleId === cycle_id).map((v) => v.issueId));
  const aCriar = issueIds.filter((id) => !jaNoCiclo.has(id));

  await prisma.$transaction(async (tx) => {
    if (deOutrosCiclos.length) {
      await tx.cycleIssue.updateMany({
        where: { id: { in: deOutrosCiclos.map((v) => v.id) } },
        data: { deletedAt: new Date() },
      });
    }
    await tx.cycleIssue.createMany({
      data: aCriar.map((issueId) => ({ cycleId: cycle_id, issueId, workspaceId: ws.id, projectId: project_id })),
    });
  });

  set.status = 201;
  return { message: `${aCriar.length} chamados adicionados.` };
}

async function removerChamadoDoCiclo({ params, user, set }: any) {
  const { slug, project_id, cycle_id, issue_id } = params;
  const ws = await getWorkspaceOrFail(slug);
  await getProjectOrFail(ws.id, project_id, user.id);
  await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);
  await prisma.cycleIssue.updateMany({
    where: { cycleId: cycle_id, issueId: issue_id, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  set.status = 204;
  return null;
}

// ── Progress (shared handler) ─────────────────────────────────────────────────
//
// `progress/` and `cycle-progress/` return the same `TProgressSnapshot`: the
// frontend types both calls the same (workspaceActiveCyclesProgress and
// ...ProgressPro), only the path chosen by the product version changes.

async function progressoDoCiclo({ params, user, set }: any) {
  const { slug, project_id, cycle_id } = params;
  const ws = await getWorkspaceOrFail(slug);
  await getProjectOrFail(ws.id, project_id, user.id);

  const cycle = await prisma.cycle.findFirst({
    where: { id: cycle_id, projectId: project_id, deletedAt: null },
    select: { id: true },
  });
  if (!cycle) {
    set.status = 404;
    return { detail: "Cycle not found." };
  }

  return instantaneoDeProgresso((await resumirCiclos([cycle_id])).get(cycle_id) ?? resumoZerado());
}

export const cycleModule = new Elysia({ prefix: "/workspaces/:slug/projects/:project_id" })
  .use(authPlugin)

  // ── Date check (before the dynamic cycle routes) ────────────────────────────

  .post("/cycles/date-check/", async ({ params: { slug, project_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const b = body as any;
    if (!b.start_date || !b.end_date) {
      set.status = 400;
      return { detail: "Start and end dates are required." };
    }

    const inicio = new Date(b.start_date);
    const fim = new Date(b.end_date);

    // Two intervals overlap when each one starts before the end of the other.
    // A single condition covers the three cases (overlapping on the left, on the right and
    // contained) that the legacy system wrote separately.
    const sobreposto = await prisma.cycle.findFirst({
      where: {
        projectId: project_id,
        deletedAt: null,
        startDate: { lte: fim },
        endDate: { gte: inicio },
        ...(b.cycle_id ? { id: { not: b.cycle_id } } : {}),
      },
      select: { id: true, name: true },
    });

    if (!sobreposto) return { status: true };
    return { status: false, error: `A cycle ("${sobreposto.name}") already exists in this date range.` };
  })

  // ── Cycle favorites ─────────────────────────────────────────────────────────
  //
  // The frontend calls `user-favorite-cycles/` (CycleService.addCycleToFavorites /
  // removeCycleFromFavorites). It is the same table as the workspace `/favorites/`,
  // with the type fixed to "cycle".

  .get("/user-favorite-cycles/", async ({ params: { slug, project_id }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);

    const cycles = await prisma.cycle.findMany({ where: { projectId: project_id, deletedAt: null } });
    const porId = new Map(cycles.map((c) => [c.id, c]));

    const favoritos = await prisma.userFavorite.findMany({
      where: {
        workspaceId: ws.id,
        userId: user.id,
        entityType: "cycle",
        entityId: { in: [...porId.keys()] },
        deletedAt: null,
      },
      orderBy: { sequence: "asc" },
    });

    const resumos = await resumirCiclos(favoritos.map((f) => f.entityId));
    return favoritos.map((favorito) => ({
      id: favorito.id,
      user: user.id,
      cycle: favorito.entityId,
      cycle_detail: serializeCycle(porId.get(favorito.entityId), resumos.get(favorito.entityId), true),
      created_at: isoDate(favorito.createdAt),
      updated_at: isoDate(favorito.updatedAt),
    }));
  })

  .post("/user-favorite-cycles/", async ({ params: { slug, project_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);

    const cycleId = (body as any)?.cycle;
    const cycle = cycleId
      ? await prisma.cycle.findFirst({ where: { id: cycleId, projectId: project_id, deletedAt: null } })
      : null;
    if (!cycle) {
      set.status = 400;
      return { detail: "Cycle not found." };
    }

    // Favoriting twice must not create two rows: the star is a boolean.
    const existente = await prisma.userFavorite.findFirst({
      where: { workspaceId: ws.id, userId: user.id, entityType: "cycle", entityId: cycle.id, deletedAt: null },
    });
    const favorito =
      existente ??
      (await prisma.userFavorite.create({
        data: {
          workspaceId: ws.id,
          userId: user.id,
          entityType: "cycle",
          entityId: cycle.id,
          name: cycle.name,
        },
      }));

    set.status = 201;
    return { id: favorito.id, user: user.id, cycle: cycle.id, entity_type: "cycle", entity_identifier: cycle.id };
  })

  .delete("/user-favorite-cycles/:cycle_id/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    // Idempotent: unfavoriting what is not a favorite is not an error for the screen.
    await prisma.userFavorite.updateMany({
      where: { workspaceId: ws.id, userId: user.id, entityType: "cycle", entityId: cycle_id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    set.status = 204;
    return null;
  })

  // ── Archived cycles ─────────────────────────────────────────────────────────

  .get("/archived-cycles/", async ({ params: { slug, project_id }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);

    const cycles = await prisma.cycle.findMany({
      where: { projectId: project_id, deletedAt: null, archivedAt: { not: null } },
      orderBy: { archivedAt: "desc" },
    });
    return serializarCiclos(cycles, ws.id, user.id);
  })

  .get("/archived-cycles/:cycle_id/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);

    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null, archivedAt: { not: null } },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Archived cycle not found." };
    }
    return serializarCiclo(cycle, ws.id, user.id);
  })

  // ── CRUD ────────────────────────────────────────────────────────────────────

  .get("/cycles/", async ({ params: { slug, project_id }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    // Archived cycles leave the main listing and only appear in /archived-cycles/.
    const where: any = { projectId: project_id, deletedAt: null, archivedAt: null };

    // `cycle_view=current` is what the active cycle tab asks for (getCyclesWithParams
    // with "current"): returns only the cycle in progress.
    if (query.cycle_view === "current") {
      const agora = new Date();
      where.startDate = { lte: agora };
      where.endDate = { gte: agora };
    }

    const cycles = await prisma.cycle.findMany({ where, orderBy: { createdAt: "desc" } });
    // Plain array, no envelope: the frontend store does `response.forEach(...)`
    // directly on the body (cycle.store.ts, fetchAllCycles/fetchActiveCycle).
    return serializarCiclos(cycles, ws.id, user.id);
  })

  .post("/cycles/", async ({ params: { slug, project_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const b = body as any;
    if (!b.name) {
      set.status = 400;
      return { detail: "Name is required." };
    }

    const cycle = await prisma.cycle.create({
      data: {
        projectId: project_id,
        workspaceId: ws.id,
        ownedById: user.id,
        name: b.name,
        description: b.description ?? null,
        startDate: b.start_date ? new Date(b.start_date) : null,
        endDate: b.end_date ? new Date(b.end_date) : null,
        externalSource: b.external_source ?? null,
        externalId: b.external_id ?? null,
        createdById: user.id,
      },
    });

    set.status = 201;
    return serializarCiclo(cycle, ws.id, user.id);
  })

  .get("/cycles/:cycle_id/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Cycle not found." };
    }
    return serializarCiclo(cycle, ws.id, user.id);
  })

  .patch("/cycles/:cycle_id/", async ({ params: { slug, project_id, cycle_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null },
      select: { id: true },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Cycle not found." };
    }

    const b = body as any;
    const data: any = {};
    if (b.name !== undefined) data.name = b.name;
    if (b.description !== undefined) data.description = b.description;
    if (b.start_date !== undefined) data.startDate = b.start_date ? new Date(b.start_date) : null;
    if (b.end_date !== undefined) data.endDate = b.end_date ? new Date(b.end_date) : null;
    if (b.status !== undefined) data.status = b.status;

    const atualizado = await prisma.cycle.update({ where: { id: cycle_id }, data });
    return serializarCiclo(atualizado, ws.id, user.id);
  })

  .delete("/cycles/:cycle_id/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);
    await prisma.cycle.update({ where: { id: cycle_id }, data: { deletedAt: new Date() } });
    set.status = 204;
    return null;
  })

  // ── Archive / unarchive ─────────────────────────────────────────────────────

  .post("/cycles/:cycle_id/archive/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Cycle not found." };
    }

    const arquivado = await prisma.cycle.update({ where: { id: cycle_id }, data: { archivedAt: new Date() } });
    return serializarCiclo(arquivado, ws.id, user.id);
  })

  .delete("/cycles/:cycle_id/archive/", async ({ params: { slug, project_id, cycle_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Cycle not found." };
    }

    const restaurado = await prisma.cycle.update({ where: { id: cycle_id }, data: { archivedAt: null } });
    return serializarCiclo(restaurado, ws.id, user.id);
  })

  // ── Progress ────────────────────────────────────────────────────────────────

  .get("/cycles/:cycle_id/progress/", (ctx) => progressoDoCiclo(ctx))
  .get("/cycles/:cycle_id/cycle-progress/", (ctx) => progressoDoCiclo(ctx))

  // ── Analytics (distribution by assignee, label and stage) ───────────────────

  .get("/cycles/:cycle_id/analytics/", async ({ params: { slug, project_id, cycle_id }, user, query, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);

    const cycle = await prisma.cycle.findFirst({
      where: { id: cycle_id, projectId: project_id, deletedAt: null },
      select: { id: true, startDate: true, endDate: true },
    });
    if (!cycle) {
      set.status = 404;
      return { detail: "Cycle not found." };
    }

    // `type=points` weighs each ticket by its estimate point; any other
    // value counts one per ticket. The frontend stores the response in
    // `estimate_distribution` or `distribution` depending on the parameter.
    const tipo: TTipoAnalise = query.type === "points" ? "points" : "issues";

    const vinculos = await prisma.cycleIssue.findMany({
      where: vinculosVivosWhere([cycle_id]),
      select: {
        issue: {
          select: {
            completedAt: true,
            estimatePoint: { select: { value: true } },
            state: { select: { id: true, name: true, color: true, group: true } },
            assignees: {
              where: { deletedAt: null },
              select: {
                assignee: {
                  select: {
                    id: true, displayName: true, firstName: true, lastName: true, avatar: true, avatarUrl: true,
                  },
                },
              },
            },
            labels: {
              where: { deletedAt: null },
              select: { label: { select: { id: true, name: true, color: true } } },
            },
          },
        },
      },
    });

    const responsaveis = criarDistribuicao<{
      assignee_id: string | null;
      avatar_url: string | null;
      first_name: string | null;
      last_name: string | null;
      display_name: string | null;
    }>(tipo);
    const etiquetas = criarDistribuicao<{
      label_id: string | null;
      label_name: string | null;
      color: string | null;
    }>(tipo);
    const etapas = criarDistribuicao<{
      state_id: string | null;
      state_name: string | null;
      color: string | null;
      group: TStateGroup;
    }>(tipo);

    const conclusoes: TConclusao[] = [];
    let totalGeral = 0;

    for (const { issue } of vinculos) {
      const grupo = normalizarGrupo(issue.state?.group);
      const concluido = grupo === "completed";
      const peso = tipo === "points" ? valorDoPonto(issue.estimatePoint?.value) : 1;
      totalGeral += peso;
      if (concluido && issue.completedAt) conclusoes.push({ data: issue.completedAt, peso });

      etapas.adicionar(
        issue.state?.id ?? "sem-etapa",
        {
          state_id: issue.state?.id ?? null,
          state_name: issue.state?.name ?? null,
          color: issue.state?.color ?? null,
          group: grupo,
        },
        concluido,
        peso,
      );

      // A ticket with two assignees counts in both: the distribution is per
      // person, not a partition of the tickets.
      for (const pessoa of ouNenhum(issue.assignees.map((a) => a.assignee))) {
        responsaveis.adicionar(
          pessoa?.id ?? "sem-responsavel",
          {
            assignee_id: pessoa?.id ?? null,
            avatar_url: pessoa?.avatarUrl ?? pessoa?.avatar ?? null,
            first_name: pessoa?.firstName ?? null,
            last_name: pessoa?.lastName ?? null,
            display_name: pessoa?.displayName ?? null,
          },
          concluido,
          peso,
        );
      }

      for (const etiqueta of ouNenhum(issue.labels.map((l) => l.label))) {
        etiquetas.adicionar(
          etiqueta?.id ?? "sem-etiqueta",
          {
            label_id: etiqueta?.id ?? null,
            label_name: etiqueta?.name ?? null,
            color: etiqueta?.color ?? null,
          },
          concluido,
          peso,
        );
      }
    }

    return {
      assignees: responsaveis.valores(),
      labels: etiquetas.valores(),
      states: etapas.valores(),
      completion_chart: montarGraficoConclusao(cycle.startDate, cycle.endDate, conclusoes, totalGeral),
    };
  })

  // ── Per-user display preferences ────────────────────────────────────────────

  .get("/cycles/:cycle_id/user-properties/", async ({ params: { slug, project_id, cycle_id }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const props = await prisma.cycleUserProperties.findUnique({
      where: { cycleId_userId: { cycleId: cycle_id, userId: user.id } },
    });
    return serializeUserProperties(props, cycle_id, user.id);
  })

  .patch("/cycles/:cycle_id/user-properties/", async ({ params: { slug, project_id, cycle_id }, body, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const b = body as any;
    const props = await prisma.cycleUserProperties.upsert({
      where: { cycleId_userId: { cycleId: cycle_id, userId: user.id } },
      create: {
        cycleId: cycle_id,
        userId: user.id,
        workspaceId: ws.id,
        projectId: project_id,
        filters: b.filters ?? {},
        displayFilters: b.display_filters ?? {},
        displayProperties: b.display_properties ?? {},
        richFilters: b.rich_filters ?? {},
      },
      update: {
        ...(b.filters !== undefined && { filters: b.filters }),
        ...(b.display_filters !== undefined && { displayFilters: b.display_filters }),
        ...(b.display_properties !== undefined && { displayProperties: b.display_properties }),
        ...(b.rich_filters !== undefined && { richFilters: b.rich_filters }),
      },
    });
    return serializeUserProperties(props, cycle_id, user.id);
  })

  // ── Transferring tickets between cycles ─────────────────────────────────────

  .post("/cycles/:cycle_id/transfer-issues/", async ({ params: { slug, project_id, cycle_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireProjectAction(ws.id, project_id, user.id, EProjectAction.CYCLE_MANAGE);

    const novoCicloId = (body as any)?.new_cycle_id;
    if (!novoCicloId) { set.status = 400; return { detail: "The destination cycle is required." }; }
    if (novoCicloId === cycle_id) { set.status = 400; return { detail: "The destination cycle must be different from the source." }; }

    const destino = await prisma.cycle.findFirst({
      where: { id: novoCicloId, projectId: project_id, deletedAt: null, archivedAt: null },
      select: { id: true, endDate: true },
    });
    if (!destino) { set.status = 400; return { detail: "Destination cycle not found." }; }

    // The legacy system refuses to transfer to an already completed cycle: the tickets
    // would vanish from the active board with nobody working on them.
    if (destino.endDate && destino.endDate < new Date()) {
      set.status = 400;
      return { detail: "The destination cycle has already ended." };
    }

    const vinculos = await prisma.cycleIssue.findMany({
      where: vinculosVivosWhere([cycle_id]),
      select: { id: true, issueId: true, issue: { select: { state: { select: { group: true } } } } },
    });

    const GRUPOS_ENCERRADOS: TStateGroup[] = ["completed", "cancelled"];
    const pendentes = vinculos.filter((v) => !GRUPOS_ENCERRADOS.includes(normalizarGrupo(v.issue.state?.group)));

    if (!pendentes.length) return { message: "No pending tickets to transfer." };

    const jaNoDestino = await prisma.cycleIssue.findMany({
      where: { cycleId: novoCicloId, issueId: { in: pendentes.map((v) => v.issueId) }, deletedAt: null },
      select: { issueId: true },
    });
    const existentes = new Set(jaNoDestino.map((v) => v.issueId));
    const aCriar = pendentes.filter((v) => !existentes.has(v.issueId));

    // A single transaction: if creation in the destination fails, the old link must not
    // stay deleted — the tickets would vanish from both cycles.
    await prisma.$transaction(async (tx) => {
      await tx.cycleIssue.updateMany({
        where: { id: { in: pendentes.map((v) => v.id) } },
        data: { deletedAt: new Date() },
      });
      await tx.cycleIssue.createMany({
        data: aCriar.map((v) => ({
          cycleId: novoCicloId,
          issueId: v.issueId,
          workspaceId: ws.id,
          projectId: project_id,
        })),
      });
    });

    return { message: `${pendentes.length} chamados transferidos.` };
  })

  // ── Cycle tickets ───────────────────────────────────────────────────────────
  //
  // `issues/` is the historical path of the TS API; `cycle-issues/` is what the
  // frontend calls (CycleService.getCycleIssues, IssueService.addIssueToCycle,
  // removeIssueFromCycle). Same handlers in both.

  .get("/cycles/:cycle_id/issues/", (ctx) => listarChamadosDoCiclo(ctx))
  .get("/cycles/:cycle_id/cycle-issues/", (ctx) => listarChamadosDoCiclo(ctx))

  .post("/cycles/:cycle_id/issues/", (ctx) => adicionarChamadosAoCiclo(ctx))
  .post("/cycles/:cycle_id/cycle-issues/", (ctx) => adicionarChamadosAoCiclo(ctx))

  .delete("/cycles/:cycle_id/issues/:issue_id/", (ctx) => removerChamadoDoCiclo(ctx))
  .delete("/cycles/:cycle_id/cycle-issues/:issue_id/", (ctx) => removerChamadoDoCiclo(ctx));
