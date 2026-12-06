/**
 * Advanced analytics — the three endpoints the Analytics screen consumes.
 *
 * The frontend (`AnalyticsService`) has always called `advance-analytics`,
 * `advance-analytics-stats` and `advance-analytics-charts`; none existed in the
 * TypeScript backend, so the screen opened with **all counters at zero** and
 * empty charts, even with 50 thousand tickets in the database.
 *
 * Expected formats (defined in `packages/types/src/analytics.ts`):
 *  - `advance-analytics?tab=overview`    → workspace counters
 *  - `advance-analytics?tab=work-items`  → counters by stage group
 *  - `advance-analytics-charts?type=...` → `TChartData[]` or `{schema, data}`
 *  - `advance-analytics-stats?type=...`  → one row per project/assignee
 *
 * `?type=points` switches the metric: instead of COUNTING tickets, it SUMS the
 * estimate points (it is the `y_axis=estimate` of the legacy Django, in `utils/analytics_plot.py`).
 */
import Elysia from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import { pontosDoValor, somarPontosDosChamados } from "@utils/estimate";
import { ROTULO_DE_PRIORIDADE } from "@utils/prioridade";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";

type Consulta = Record<string, unknown>;

/** Base filter shared by all endpoints of this screen. */
function filtroChamados(workspaceId: string, query: Consulta, projectId?: string) {
  const projetos = String(query.project_ids ?? "")
    .split(",")
    .filter(Boolean);

  return {
    workspaceId,
    deletedAt: null,
    isDraft: false,
    ...(projectId ? { projectId } : projetos.length ? { projectId: { in: projetos } } : {}),
    ...(query.cycle_id ? { cycleIssues: { some: { cycleId: String(query.cycle_id) } } } : {}),
    ...(query.module_id ? { moduleIssues: { some: { moduleId: String(query.module_id) } } } : {}),
  } as any;
}

/** Counters for the "Overview" tab. */
async function visaoGeral(workspaceId: string, where: any) {
  const membros = { workspaceId, isActive: true, deletedAt: null };
  const [total_users, total_admins, total_members, total_guests, total_projects, total_work_items, total_cycles, total_intake] =
    await Promise.all([
      prisma.workspaceMember.count({ where: membros }),
      // Fork levels: 5 viewer · 6 service · 8 quality · 12 IT
      // · 15 member · 18 manager · 20 admin. From 6 up the person works
      // on the tickets; below that they only read.
      // permissao-estrutural: count for the dashboard, not an access check.
      prisma.workspaceMember.count({ where: { ...membros, role: { gte: 20 } } }),
      // permissao-estrutural: count for the dashboard.
      prisma.workspaceMember.count({ where: { ...membros, role: { gte: 6, lt: 20 } } }),
      // permissao-estrutural: count for the dashboard.
      prisma.workspaceMember.count({ where: { ...membros, role: { lt: 6 } } }),
      prisma.project.count({ where: { workspaceId, deletedAt: null, archivedAt: null } }),
      prisma.issue.count({ where }),
      prisma.cycle.count({ where: { workspaceId, deletedAt: null } }),
      prisma.intakeIssue.count({ where: { workspaceId, deletedAt: null } }),
    ]);

  return contadores({
    total_users,
    total_admins,
    total_members,
    total_guests,
    total_projects,
    total_work_items,
    total_cycles,
    total_intake,
  });
}

/**
 * The screen cards read `data[campo].count` (`IAnalyticsResponseFields`), not
 * a bare number: returning the raw number left all counters at zero.
 */
function contadores(valores: Record<string, number>) {
  return Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, { count: v, filter_count: v }]));
}

/**
 * Y-axis metric: how many tickets or how many estimate points.
 *
 * The front asks for the sum via `?type=points`; `y_axis=ESTIMATE_POINT_COUNT` is the
 * same request written in the vocabulary of `ChartYAxisMetric` (@plane/types).
 */
type Metrica = "chamados" | "pontos";

const metricaDe = (query: Consulta): Metrica =>
  query.type === "points" || query.y_axis === "ESTIMATE_POINT_COUNT" ? "pontos" : "chamados";

/** How a slice becomes a number. */
const medidorDe = (metrica: Metrica): ((where: any) => Promise<number>) =>
  metrica === "pontos" ? somarPontosDosChamados : (where: any) => prisma.issue.count({ where });

/** Counters for the "Tickets" tab, by stage group. */
async function porGrupoDeEtapa(where: any, metrica: Metrica) {
  const medir = medidorDe(metrica);
  const porGrupo = (group?: string | string[]) =>
    medir(group ? { ...where, state: { group: Array.isArray(group) ? { in: group } : group } } : where);

  const [total_work_items, started_work_items, backlog_work_items, un_started_work_items, completed_work_items] =
    await Promise.all([
      porGrupo(),
      porGrupo("started"),
      porGrupo(["backlog", "triage"]),
      porGrupo("unstarted"),
      porGrupo("completed"),
    ]);

  return contadores({ total_work_items, started_work_items, backlog_work_items, un_started_work_items, completed_work_items });
}

// ── Charts ──────────────────────────────────────────────────────────────────

/**
 * Each X-axis property knows how to group the tickets and name the groups.
 * A strategy map instead of a giant `switch`: adding a dimension
 * is adding an entry.
 */
type Agrupador = (where: any) => Promise<Array<{ key: string; name: string; count: number }>>;

const semRotulo = (valor: string | null) => valor ?? "none";

/**
 * "none" is the absence of a value, not an id: sending it to the label lookup makes
 * Postgres reject the whole query ("invalid input syntax for type uuid").
 */
const idsDe = (chaves: string[]) => chaves.filter((chave) => chave && chave !== "none");

/**
 * Priority is stored in English in the database; charts show it in the display language.
 * The labels come from `@utils/prioridade`, with its own name for absence:
 * in a legend "No priority" says more than the selector's "None".
 */
const PRIORIDADES = new Map(Object.entries({ ...ROTULO_DE_PRIORIDADE, none: "No priority" }));

type ColunaDeChamado = "stateId" | "priority" | "projectId" | "createdById" | "estimatePointId";

async function agruparPorColuna(
  where: any,
  coluna: ColunaDeChamado,
  nomear: (ids: string[]) => Promise<Map<string, string>>,
) {
  const linhas = await prisma.issue.groupBy({ by: [coluna], where, _count: { id: true } });
  const nomes = await nomear(idsDe(linhas.map((l) => semRotulo((l as any)[coluna]))));
  return linhas.map((l) => {
    const chave = semRotulo((l as any)[coluna]);
    return { key: chave, name: nomes.get(chave) ?? chave, count: l._count.id };
  });
}

/** Each dimension knows how to look up the label of its ids. */
const ROTULOS: Record<string, (ids: string[]) => Promise<Array<{ id: string; rotulo: string | null }>>> = {
  state: async (ids) =>
    (await prisma.state.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      rotulo: r.name,
    })),
  project: async (ids) =>
    (await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      rotulo: r.name,
    })),
  user: async (ids) =>
    (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((r) => ({
      id: r.id,
      rotulo: r.displayName,
    })),
  label: async (ids) =>
    (await prisma.label.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      rotulo: r.name,
    })),
  // The label of an estimate point is its value ("3", "M", …).
  estimatePoint: async (ids) =>
    (await prisma.estimatePoint.findMany({ where: { id: { in: ids } }, select: { id: true, value: true } })).map((r) => ({
      id: r.id,
      rotulo: r.value,
    })),
};

const nomesDe = async (modelo: keyof typeof ROTULOS, ids: string[]): Promise<Map<string, string>> => {
  if (!ids.length) return new Map();
  const registros = await ROTULOS[modelo](ids);
  return new Map(registros.map((r) => [r.id, r.rotulo ?? r.id]));
};

const AGRUPADORES: Record<string, Agrupador> = {
  STATES: (where) => agruparPorColuna(where, "stateId", (ids) => nomesDe("state", ids)),
  PROJECTS: (where) => agruparPorColuna(where, "projectId", (ids) => nomesDe("project", ids)),
  CREATED_BY: (where) => agruparPorColuna(where, "createdById", (ids) => nomesDe("user", ids)),
  PRIORITY: (where) => agruparPorColuna(where, "priority", async () => PRIORIDADES),
  ESTIMATE_POINTS: (where) => agruparPorColuna(where, "estimatePointId", (ids) => nomesDe("estimatePoint", ids)),
  STATE_GROUPS: async (where) => {
    const linhas = await prisma.issue.groupBy({ by: ["stateId"], where, _count: { id: true } });
    const estados = await prisma.state.findMany({
      where: { id: { in: linhas.map((l) => l.stateId!).filter(Boolean) } },
      select: { id: true, group: true },
    });
    const grupoPorEstado = new Map(estados.map((e) => [e.id, e.group]));
    const acumulado = new Map<string, number>();
    for (const linha of linhas) {
      const grupo = grupoPorEstado.get(linha.stateId ?? "") ?? "none";
      acumulado.set(grupo, (acumulado.get(grupo) ?? 0) + linha._count.id);
    }
    return [...acumulado].map(([key, count]) => ({ key, name: key, count }));
  },
  ASSIGNEES: async (where) => {
    const linhas = await prisma.issueAssignee.groupBy({
      by: ["assigneeId"],
      where: { deletedAt: null, issue: where },
      _count: { id: true },
    });
    const nomes = await nomesDe("user", linhas.map((l) => l.assigneeId));
    return linhas.map((l) => ({ key: l.assigneeId, name: nomes.get(l.assigneeId) ?? l.assigneeId, count: l._count.id }));
  },
  LABELS: async (where) => {
    const linhas = await prisma.issueLabel.groupBy({
      by: ["labelId"],
      where: { deletedAt: null, issue: where },
      _count: { id: true },
    });
    const nomes = await nomesDe("label", linhas.map((l) => l.labelId));
    return linhas.map((l) => ({ key: l.labelId, name: nomes.get(l.labelId) ?? l.labelId, count: l._count.id }));
  },
};

// ── The same groupings, summing estimate points ─────────────────────────────
//
// The count is aggregated by the database (`groupBy`), but the sum needs the VALUE of the
// point — which is text, because a scale can be categorical. So the total is
// summed here, already discarding what is not a number (see @utils/estimate).

/** Only estimated tickets enter the sum; the rest has no point to sum. */
const comEstimativa = (where: any) => ({ ...where, estimatePointId: { not: null } });

const acumular = (pares: Array<[string, number]>) => {
  const total = new Map<string, number>();
  for (const [chave, valor] of pares) total.set(chave, (total.get(chave) ?? 0) + valor);
  return total;
};

const linhasComNome = (total: Map<string, number>, nomes: Map<string, string>) =>
  [...total].map(([key, count]) => ({ key, name: nomes.get(key) ?? key, count }));

async function somarPorColuna(
  where: any,
  coluna: ColunaDeChamado,
  nomear: (ids: string[]) => Promise<Map<string, string>>,
) {
  const chamados = await prisma.issue.findMany({
    where: comEstimativa(where),
    select: { [coluna]: true, estimatePoint: { select: { value: true } } } as any,
  });
  const total = acumular(
    (chamados as any[]).map((c) => [semRotulo(c[coluna]), pontosDoValor(c.estimatePoint?.value)] as [string, number]),
  );
  return linhasComNome(total, await nomear(idsDe([...total.keys()])));
}

async function somarPorVinculo(
  where: any,
  vinculo: "issueAssignee" | "issueLabel",
  coluna: "assigneeId" | "labelId",
  modelo: keyof typeof ROTULOS,
) {
  const registros = await (prisma as any)[vinculo].findMany({
    where: { deletedAt: null, issue: comEstimativa(where) },
    select: { [coluna]: true, issue: { select: { estimatePoint: { select: { value: true } } } } },
  });
  const total = acumular(
    (registros as any[]).map((r) => [r[coluna], pontosDoValor(r.issue?.estimatePoint?.value)] as [string, number]),
  );
  return linhasComNome(total, await nomesDe(modelo, idsDe([...total.keys()])));
}

const SOMADORES: Record<string, Agrupador> = {
  STATES: (where) => somarPorColuna(where, "stateId", (ids) => nomesDe("state", ids)),
  PROJECTS: (where) => somarPorColuna(where, "projectId", (ids) => nomesDe("project", ids)),
  CREATED_BY: (where) => somarPorColuna(where, "createdById", (ids) => nomesDe("user", ids)),
  PRIORITY: (where) => somarPorColuna(where, "priority", async () => PRIORIDADES),
  ESTIMATE_POINTS: (where) => somarPorColuna(where, "estimatePointId", (ids) => nomesDe("estimatePoint", ids)),
  STATE_GROUPS: async (where) => {
    const chamados = await prisma.issue.findMany({
      where: comEstimativa(where),
      select: { state: { select: { group: true } }, estimatePoint: { select: { value: true } } },
    });
    const total = acumular(
      chamados.map((c) => [c.state?.group ?? "none", pontosDoValor(c.estimatePoint?.value)] as [string, number]),
    );
    return [...total].map(([key, count]) => ({ key, name: key, count }));
  },
  ASSIGNEES: (where) => somarPorVinculo(where, "issueAssignee", "assigneeId", "user"),
  LABELS: (where) => somarPorVinculo(where, "issueLabel", "labelId", "label"),
};

const agrupadoresDe = (metrica: Metrica) => (metrica === "pontos" ? SOMADORES : AGRUPADORES);

/** Y-axis metrics that only restrict the counted set. */
const RECORTE_METRICA: Record<string, (where: any) => any> = {
  WORK_ITEM_COUNT: (where) => where,
  PENDING_WORK_ITEM_COUNT: (where) => ({ ...where, state: { group: { in: ["backlog", "unstarted", "triage"] } } }),
  COMPLETED_WORK_ITEM_COUNT: (where) => ({ ...where, state: { group: "completed" } }),
  IN_PROGRESS_WORK_ITEM_COUNT: (where) => ({ ...where, state: { group: "started" } }),
};

/** Daily series of created x completed, in the `{schema, data}` format. */
async function criadosVersusResolvidos(where: any) {
  const chamados = await prisma.issue.findMany({
    where,
    select: { createdAt: true, completedAt: true },
    take: 20000,
  });

  const dia = (d: Date) => d.toISOString().slice(0, 10);
  const serie = new Map<string, { created_issues: number; completed_issues: number }>();
  const registrar = (chave: string, campo: "created_issues" | "completed_issues") => {
    const atual = serie.get(chave) ?? { created_issues: 0, completed_issues: 0 };
    atual[campo] += 1;
    serie.set(chave, atual);
  };

  for (const chamado of chamados) {
    registrar(dia(chamado.createdAt), "created_issues");
    if (chamado.completedAt) registrar(dia(chamado.completedAt), "completed_issues");
  }

  const data = [...serie.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, valores]) => ({ key, name: key, count: valores.created_issues, ...valores }));

  return { schema: { created_issues: "Criados", completed_issues: "Resolvidos" }, data };
}

/**
 * One row per project (or per assignee, in the single-project view).
 *
 * Rows always come from the count, so that a project with no estimate at all
 * keeps showing up in the table — zeroed, not vanished.
 */
async function tabelaDeChamados(where: any, porResponsavel: boolean, metrica: Metrica) {
  const grupos = porResponsavel ? await AGRUPADORES.ASSIGNEES(where) : await AGRUPADORES.PROJECTS(where);
  const medir = medidorDe(metrica);

  return Promise.all(
    grupos.map(async (grupo) => {
      const recorte = porResponsavel
        ? { ...where, assignees: { some: { assigneeId: grupo.key, deletedAt: null } } }
        : { ...where, projectId: grupo.key };
      const porGrupo = (group: string | string[]) =>
        medir({ ...recorte, state: { group: Array.isArray(group) ? { in: group } : group } });
      const [cancelled, completed, backlog, unstarted, started] = await Promise.all([
        porGrupo("cancelled"),
        porGrupo("completed"),
        porGrupo(["backlog", "triage"]),
        porGrupo("unstarted"),
        porGrupo("started"),
      ]);
      return {
        ...(porResponsavel
          ? { assignee_id: grupo.key, display_name: grupo.name }
          : { project_id: grupo.key, project__name: grupo.name }),
        cancelled_work_items: cancelled,
        completed_work_items: completed,
        backlog_work_items: backlog,
        un_started_work_items: unstarted,
        started_work_items: started,
      };
    }),
  );
}

// ── Routes ──────────────────────────────────────────────────────────────────

/** Registers the three endpoints under the given prefix (workspace or project). */
function rotas(prefix: string, comProjeto: boolean) {
  return new Elysia({ prefix, name: `advance-analytics${comProjeto ? "-project" : ""}` })
    .use(authPlugin)

    .get("/advance-analytics", async ({ params, user, query }) => {
      const ws = await getWorkspaceOrFail((params as any).slug);
      await requireWorkspaceMember(ws.id, user.id);
      const where = filtroChamados(ws.id, query as Consulta, comProjeto ? (params as any).project_id : undefined);
      // The overview also counts people, projects and cycles: summing points there
      // would mean nothing, so the metric only applies on the tickets tab.
      return query.tab === "work-items"
        ? porGrupoDeEtapa(where, metricaDe(query as Consulta))
        : visaoGeral(ws.id, where);
    })

    .get("/advance-analytics-charts", async ({ params, user, query }) => {
      const ws = await getWorkspaceOrFail((params as any).slug);
      await requireWorkspaceMember(ws.id, user.id);
      const where = filtroChamados(ws.id, query as Consulta, comProjeto ? (params as any).project_id : undefined);

      // The radar becomes unreadable with a hundred axes: we show the systems
      // with the most tickets (the screen labels the list accordingly).
      if (query.type === "projects") {
        const projetos = await AGRUPADORES.PROJECTS(where);
        return projetos.sort((a, b) => b.count - a.count).slice(0, 10);
      }
      if (query.type === "work-items") return criadosVersusResolvidos(where);

      // custom-work-items (and `type=points`): axes chosen by the user.
      const metrica = metricaDe(query as Consulta);
      const agrupadores = agrupadoresDe(metrica);
      const agrupador = agrupadores[String(query.x_axis ?? "PRIORITY")] ?? agrupadores.PRIORITY;
      const recorte = RECORTE_METRICA[String(query.y_axis ?? "WORK_ITEM_COUNT")] ?? RECORTE_METRICA.WORK_ITEM_COUNT;
      const grupos = await agrupador(recorte(where));
      const schema = { count: metrica === "pontos" ? "Pontos" : "Quantidade" };
      return { schema, data: grupos.sort((a, b) => b.count - a.count) };
    })

    .get("/advance-analytics-stats", async ({ params, user, query }) => {
      const ws = await getWorkspaceOrFail((params as any).slug);
      await requireWorkspaceMember(ws.id, user.id);
      const where = filtroChamados(ws.id, query as Consulta, comProjeto ? (params as any).project_id : undefined);
      return tabelaDeChamados(where, comProjeto, metricaDe(query as Consulta));
    });
}

export const advanceAnalyticsModule = new Elysia()
  .use(rotas("/workspaces/:slug", false))
  .use(rotas("/workspaces/:slug/projects/:project_id", true));
