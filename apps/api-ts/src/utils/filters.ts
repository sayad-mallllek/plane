// Issue filter parsing — the frontend packs work-item filters into a single
// URL-encoded JSON query param named `filters` (e.g. {"state_group__in":"backlog"}),
// and sometimes also sends loose params. Neither the project nor the workspace
// issue endpoints parsed `filters`, so filtering was silently ignored.
//
// normalizeFilters() merges both sources into a canonical map; applyIssueFilters()
// translates that map into a Prisma `where` (it needs prisma to resolve
// state groups → state ids).
import prisma from "@db";
import { instanteDaEntrada } from "@utils/prazo";

type FilterMap = Record<string, string[]>;

// Coerce a filter value (CSV string | array | single) into a clean string[].
function toArray(v: unknown): string[] {
  if (v === undefined || v === null || v === "") return [];
  if (Array.isArray(v)) return v.flatMap((x) => toArray(x));
  return String(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// Map a raw filter key (possibly Django-style with __in/__id suffix) to a canonical key.
// The screen also sends `__exact` (a single chosen value) and `__range` (dates):
// without them the condition was discarded and the filter for ONE state returned everything.
function canonicalKey(raw: string): string | null {
  const k = raw.replace(/__(in|id|exact|range)$/i, "");
  switch (k) {
    case "priority":
      return "priority";
    case "state":
    case "state_id":
      return "state";
    case "state_group":
    case "state__group":
      return "state_group";
    case "state_name":
    case "state__name":
      return "state_name";
    case "assignees":
    case "assignee":
    case "assignee_id":
      return "assignees";
    case "labels":
    case "label":
    case "label_id":
      return "labels";
    case "entity":
    case "entity_id":
      return "entity";
    case "created_by":
    case "created_by_id":
      return "created_by";
    case "mentions":
    case "mention":
    case "mention_id":
      return "mentions";
    case "project":
    case "project_id":
      return "project";
    case "subscriber":
    case "subscriber_id":
      return "subscriber";
    case "cycle":
    case "cycle_id":
      return "cycle";
    case "module":
    case "module_id":
    case "issue_module__module":
      return "module";
    case "start_date":
      return "start_date";
    case "target_date":
      return "target_date";
    default:
      return null;
  }
}

/** Merge the JSON `filters` param and loose query params into a canonical FilterMap. */
export function normalizeFilters(query: Record<string, unknown>): FilterMap {
  const out: FilterMap = {};
  const add = (rawKey: string, value: unknown) => {
    const key = canonicalKey(rawKey);
    if (!key) return;
    const vals = toArray(value);
    if (!vals.length) return;
    out[key] = [...(out[key] ?? []), ...vals];
  };

  // 1. JSON `filters` param. The frontend now wraps conditions in nested
  // `and`/`or` arrays (e.g. {"and":[{"state_group__in":"started"},{"priority__in":"medium"}]}),
  // so walk the tree recursively instead of reading only the top-level object.
  const walk = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === "and" || k === "or") walk(v);
      else add(k, v);
    }
  };
  if (typeof query.filters === "string" && query.filters) {
    try {
      walk(JSON.parse(query.filters as string));
    } catch {
      // ignore malformed filters json
    }
  }

  // 2. Loose query params (fallback / direct API callers)
  for (const [k, v] of Object.entries(query)) {
    if (k === "filters") continue;
    add(k, v);
  }

  return out;
}

type EscopoDoFiltro = { projectId?: string; workspaceId?: string };

/**
 * The chosen ids and, in the workspace, all states with the same name:
 * the screen lists each name only once, but each system has its own id.
 */
async function findIdsDosEstados(ids: string[], scope: EscopoDoFiltro): Promise<string[]> {
  if (!scope.workspaceId) return ids;
  const nomes = await prisma.state.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { name: true },
    distinct: ["name"],
  });
  if (!nomes.length) return ids;
  const deMesmoNome = await prisma.state.findMany({
    where: { name: { in: nomes.map((s) => s.name) }, workspaceId: scope.workspaceId, deletedAt: null },
    select: { id: true },
  });
  return [...new Set([...ids, ...deMesmoNome.map((s) => s.id)])];
}

/** The ids of the states with the chosen names (the board-by-stage column), within the scope. */
async function findIdsDasEtapas(nomes: string[], scope: EscopoDoFiltro): Promise<string[]> {
  const estados = await prisma.state.findMany({
    where: {
      name: { in: nomes },
      deletedAt: null,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.workspaceId ? { workspaceId: scope.workspaceId } : {}),
    },
    select: { id: true },
  });
  return estados.map((s) => s.id);
}

/** The ids of the states in the chosen groups, within the scope. */
async function findIdsDosGrupos(grupos: string[], scope: EscopoDoFiltro): Promise<string[]> {
  const estados = await prisma.state.findMany({
    where: {
      group: { in: grupos },
      deletedAt: null,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.workspaceId ? { workspaceId: scope.workspaceId } : {}),
    },
    select: { id: true },
  });
  return estados.map((s) => s.id);
}

/**
 * Apply a normalized FilterMap onto a Prisma `where`. Mutates and returns `where`.
 * `scope` bounds the state-group lookup to a project or workspace.
 */
export async function applyIssueFilters(where: any, filters: FilterMap, scope: EscopoDoFiltro): Promise<any> {
  if (filters.priority?.length) where.priority = { in: filters.priority };
  if (filters.created_by?.length) where.createdById = { in: filters.created_by };
  // entity (customer/agency) — ids are workspace-scoped, so the same set works at
  // both the project and the workspace level.
  if (filters.entity?.length) where.entityId = { in: filters.entity };
  if (filters.project?.length) where.projectId = where.projectId ? where.projectId : { in: filters.project };
  if (filters.assignees?.length) where.assignees = { some: { assigneeId: { in: filters.assignees }, deletedAt: null } };
  // IssueMention.mentionId (not `mentionedId`): the wrong name made Prisma
  // reject the whole query, so filtering by mention returned 500.
  if (filters.mentions?.length) where.mentions = { some: { mentionId: { in: filters.mentions }, deletedAt: null } };
  // subscriber_id is offered in the "My tickets" filter panel; without this
  // line the key was normalized and then discarded (filter with no effect).
  if (filters.subscriber?.length)
    where.subscribers = { some: { subscriberId: { in: filters.subscriber }, deletedAt: null } };
  if (filters.cycle?.length) where.cycleIssues = { some: { cycleId: { in: filters.cycle }, deletedAt: null } };
  if (filters.module?.length) where.moduleIssues = { some: { moduleId: { in: filters.module }, deletedAt: null } };

  // labels — workspace-level views deduplicate labels by name, so a single selected
  // label id must match every same-named label across the workspace's projects.
  if (filters.labels?.length) {
    const labelIdSet = new Set<string>(filters.labels);
    if (scope.workspaceId) {
      const names = await prisma.label.findMany({
        where: { id: { in: filters.labels }, deletedAt: null },
        select: { name: true },
        distinct: ["name"],
      });
      if (names.length) {
        const sameName = await prisma.label.findMany({
          where: { name: { in: names.map((l) => l.name) }, workspaceId: scope.workspaceId, deletedAt: null },
          select: { id: true },
        });
        for (const l of sameName) labelIdSet.add(l.id);
      }
    }
    where.labels = { some: { labelId: { in: [...labelIdSet] }, deletedAt: null } };
  }

  // State and state group: each becomes a set of ids, and the screen combines
  // the conditions with "and", so the INTERSECTION applies. An empty set is a
  // legitimate result: a state filter that resolves to no id returns an
  // EMPTY list, never the whole list.
  const conjuntosDeEstado = [
    filters.state?.length ? await findIdsDosEstados(filters.state, scope) : null,
    filters.state_group?.length ? await findIdsDosGrupos(filters.state_group, scope) : null,
    filters.state_name?.length ? await findIdsDasEtapas(filters.state_name, scope) : null,
  ].filter((ids): ids is string[] => ids !== null);
  if (conjuntosDeEstado.length)
    where.stateId = { in: conjuntosDeEstado.reduce((acc, ids) => acc.filter((id) => ids.includes(id))) };

  // Dates. The front sends the bounds of a range as SEPARATE ENTRIES —
  // `toArray` splits the query on commas —, each in the Django format
  // "<date>;<token>" (e.g. "2026-01-01;after,2026-01-31;before"). The previous
  // version read only `raw[0]` and still treated the token as if it were the second
  // date: a range became equality on the start date and returned 0 tickets.
  //
  // Now that the due date has a time, the range edge matters: `lte` with
  // "2026-09-30" read as 00:00 would exclude the ticket due at 5pm on the 30th
  // — exactly the day the user asked for. The legacy Django compared against a
  // DATE column, so `__lte` was already inclusive of the whole day; keeping that is
  // parity, not invention. So each bound takes its day edge:
  // start for `gte`, end for `lte`. See @utils/prazo.
  /** Each token says which edge of the range the date occupies. */
  const BORDA: Record<string, "gte" | "lte"> = {
    after: "gte",
    from: "gte",
    start: "gte",
    gte: "gte",
    before: "lte",
    to: "lte",
    end: "lte",
    lte: "lte",
  };
  const applyDate = (field: string, raw: string[]) => {
    const range: Record<string, Date> = {};
    const soltas: string[] = [];

    const ehData = (texto?: string) => Boolean(texto) && instanteDaEntrada(texto, "inicio") !== null;
    /** Writes the bound already at the day edge it occupies. */
    const limite = (lado: "gte" | "lte", texto: string) => {
      const instante = instanteDaEntrada(texto, lado === "gte" ? "inicio" : "fim");
      if (instante) range[lado] = instante;
    };
    const emMilissegundos = (texto: string) => instanteDaEntrada(texto, "inicio")!.getTime();

    for (const entrada of raw) {
      const [primeira, segunda] = entrada.split(";").map((p) => p.trim());
      const token = segunda ? BORDA[segunda.toLowerCase()] : undefined;

      // "<date>;<token>" — the token says which edge the date occupies.
      if (token) {
        limite(token, primeira);
        continue;
      }
      // "<date>;<date>" brings the whole range in a single entry. With the first
      // unreadable, only the upper bound is usable.
      if (ehData(segunda)) {
        if (ehData(primeira)) limite("gte", primeira);
        limite("lte", segunda);
        continue;
      }
      if (ehData(primeira)) soltas.push(primeira);
    }

    // Two dates without a token ("a,b") also describe a range.
    if (soltas.length >= 2) {
      const ordenadas = [...soltas].sort((x, y) => emMilissegundos(x) - emMilissegundos(y));
      if (range.gte === undefined) limite("gte", ordenadas[0]);
      if (range.lte === undefined) limite("lte", ordenadas[ordenadas.length - 1]);
    } else if (soltas.length === 1 && !Object.keys(range).length) {
      // A lone date is the WHOLE DAY. Before it became exact equality, which only
      // worked while every due date was exactly midnight; with a time,
      // "due on 09/30" would match nothing.
      limite("gte", soltas[0]);
      limite("lte", soltas[0]);
    }

    if (Object.keys(range).length) where[field] = range;
  };
  if (filters.target_date?.length) applyDate("targetDate", filters.target_date);
  if (filters.start_date?.length) applyDate("startDate", filters.start_date);

  return where;
}

/**
 * Combines the restriction of ONE group (a board column) with the one the filter already
 * imposed on the same field, instead of replacing it.
 *
 * Grouped responses built each column with `{...where, stateId: <group
 * states>}`, which erased the `stateId` coming from the filter. Visible result:
 * filtering by "Triage" returned `total_count: 23` and, next to it, the columns
 * "Em andamento 1573" and "Concluído 49370" — the list seemed to ignore the filter.
 *
 * An empty intersection is a legitimate result: it means that column has
 * nothing inside the filter, and `{in: []}` is exactly what the query needs.
 */
export function restringirAoGrupo(doFiltro: unknown, doGrupo: unknown): unknown {
  const lista = (v: unknown): string[] | null => {
    if (typeof v === "string") return [v];
    if (Array.isArray(v)) return v as string[];
    if (v && typeof v === "object" && Array.isArray((v as { in?: unknown }).in)) return (v as { in: string[] }).in;
    return null;
  };

  const grupo = lista(doGrupo);
  if (!grupo) return doGrupo;

  const filtro = lista(doFiltro);
  if (!filtro) return { in: grupo };

  return { in: grupo.filter((v) => filtro.includes(v)) };
}
