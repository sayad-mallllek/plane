/**
 * PostgreSQL full-text + trigram search infrastructure.
 *
 * We rely on native Postgres features instead of application-side fuzzy term
 * generation:
 *   - `tsvector` / `websearch_to_tsquery` for stemmed, language-aware matching
 *   - `pg_trgm` (`%` operator, `similarity()`) for typo / transposition tolerance
 *   - `unaccent` (via a custom `pt_unaccent` text-search config) so accented and
 *     unaccented spellings match interchangeably
 *
 * `ensureSearchIndexes()` is idempotent: it creates the extensions, the custom
 * text-search configuration and the GIN indexes if they are missing, then runs
 * ANALYZE. It is safe to call on every boot and is also exposed through an
 * authenticated reindex route so operators can refresh statistics on demand.
 */
import prisma from "@db";
import { Prisma } from "@prisma/client";
import { parseNumeroDoChamado } from "@utils/numero-do-chamado";
import { EProjectAction, hasWorkspaceAction } from "@utils/permission-checks";
import { findMemberProjectIds } from "@utils/workspace";

/** Name of the custom text-search configuration (portuguese + unaccent). */
export const PT_FTS_CONFIG = "pt_unaccent";

/**
 * SQL expression that builds the searchable document for an issue row.
 * MUST stay byte-for-byte identical to the indexed expression in
 * `ensureSearchIndexes()` so the planner can use `idx_issues_fts`.
 */
export const ISSUE_FTS_DOC = `to_tsvector('${PT_FTS_CONFIG}', coalesce(name,'') || ' ' || coalesce(description_stripped,'') || ' ' || coalesce(legacy_ticket_number,''))`;

/** Same as {@link ISSUE_FTS_DOC} but for a query aliased as `i`. */
export const ISSUE_FTS_DOC_I = `to_tsvector('${PT_FTS_CONFIG}', coalesce(i.name,'') || ' ' || coalesce(i.description_stripped,'') || ' ' || coalesce(i.legacy_ticket_number,''))`;

/**
 * Title-only document (alias `i`), used for RANKING — never for filtering.
 *
 * Ranking by the full document forces Postgres to build the `tsvector` of
 * title + description of every matched row: on a broad search ("erro", 20 thousand
 * tickets) that alone cost ~3 s. The title is short, fits the budget and is
 * the signal the user really expects to see at the top.
 */
export const ISSUE_TITLE_DOC_I = `to_tsvector('${PT_FTS_CONFIG}', coalesce(i.name,''))`;

/** Searchable document for an issue comment (alias `c`). */
export const COMMENT_FTS_DOC_C = `to_tsvector('${PT_FTS_CONFIG}', coalesce(c.comment_stripped,''))`;

/**
 * Canonical notation of a legacy ticket number, or null when the term does not
 * look like a legacy number.
 *
 * The service desk stored "500-2026", but whoever searches types it the way they remember:
 * "500/2026", "500 2026", "500.2026" or "5002026". Translating to the
 * stored notation lets the search match through the trigram index, without scanning the table.
 *
 * Returns null when the typed notation is already the canonical one — then there is no extra search
 * to do.
 */
export function grafiaCanonicaDoNumeroLegado(termo: string): string | null {
  const limpo = termo.trim();

  const comSeparador = /^(\d{1,6})\s*[-/._\s]\s*(\d{2,4})$/.exec(limpo);
  if (comSeparador) {
    const canonica = `${comSeparador[1]}-${comSeparador[2]}`;
    return canonica === limpo ? null : canonica;
  }

  // "5002026" → "500-2026". Only when the last four digits are a plausible
  // year; otherwise it is a loose number and a hyphen must not be invented.
  const coladas = /^(\d{1,6})(\d{4})$/.exec(limpo);
  if (coladas) {
    const ano = Number(coladas[2]);
    if (ano >= 1990 && ano <= 2099) return `${coladas[1]}-${coladas[2]}`;
  }

  return null;
}

/**
 * Composite key "IDENTIFIER-sequence" ("ALMOXA-954"), or null when the
 * term does not look like that.
 *
 * That is how the ticket appears on screen, in links and in emails, so that is how
 * the person copies and pastes it. Accepts the notations people type: lowercase
 * ("almoxa-954"), with a space ("ALMOXA 954"), with an underscore or slash.
 */
export function chaveDoChamado(termo: string): { identificador: string; sequencial: number } | null {
  const casou = /^([A-Za-z][A-Za-z0-9]*)[-\s_/]+(\d{1,10})$/.exec(termo.trim());
  if (!casou) return null;
  return { identificador: casou[1], sequencial: Number(casou[2]) };
}

/** A ticket row returned by {@link findChamados}. */
export type ChamadoEncontrado = {
  id: string;
  name: string;
  sequence_id: number;
  priority: string;
  legacy_ticket_number: string | null;
  /** Yearly number "12-2026" (see @utils/numero-do-chamado). */
  ticket_number: string | null;
  state_group: string | null;
  state_name: string | null;
  project_id: string | null;
  project_identifier: string | null;
  project_name: string | null;
};

/**
 * The workspace ticket search — **the only one**.
 *
 * There used to be two: this one, complete, behind `/global-search/`, and a second,
 * short one, inside `/search/` (the one the ⌘K palette uses), which only looked at the title and
 * the legacy number. Because of that, searching "ALMOXA-954" in the palette found
 * nothing while the same search on `/global-search/` returned the ticket at the top.
 * Two implementations of the same question is the defect; the routes now call this
 * function and only change the response format.
 *
 * The query is written as a UNION of independent searches, one per index, and
 * NOT as a giant `OR`. The reason is the execution plan: an `OR` mixing different
 * columns and an `EXISTS` on comments cannot be converted into an index scan,
 * so Postgres scanned all 51 thousand `issues` rows computing
 * `to_tsvector` on each — 13 s to 23 s per search. With the union, each arm
 * goes in through its own GIN (idx_issues_fts, idx_issues_name_trgm,
 * idx_issues_legacy_trgm, idx_comments_fts, idx_issues_project_sequence) and the
 * same result comes out in tens of milliseconds.
 *
 * Arms:
 *  - title + description + legacy number, stemmed and accent-insensitive (FTS)
 *  - title with typo tolerance (trigram)
 *  - legacy ticket number, as the person types it ("500-2026")
 *  - comment body (FTS)
 *  - composite key "ALMOXA-954", when the term looks like that
 *  - yearly number "12-2026", when the term looks like that
 *
 * The comment trigram (`comment_stripped % q`) was removed on purpose:
 * measured in production, it cost 3 s to 8 s and brought practically nothing —
 * similarity of a short term against a long comment almost never passes
 * the threshold.
 *
 * @param workspaceId workspace to which the search is restricted.
 * @param termo what the person typed, already without the decorative "#".
 * @param limite row cap; the ordering is the server's and must be kept.
 */
export async function findChamados(workspaceId: string, termo: string, limite: number): Promise<ChamadoEncontrado[]> {
  const q = termo.trim().replace(/^#/, "");
  if (!q) return [];

  const chave = chaveDoChamado(q);
  const chaveBranch = chave
    ? Prisma.sql`
        UNION
        SELECT i.id FROM issues i
          JOIN projects p ON p.id = i.project_id
         WHERE i.deleted_at IS NULL AND i.is_draft = false
           AND upper(p.identifier) = upper(${chave.identificador})
           AND i.sequence_id = ${chave.sequencial}`
    : Prisma.empty;
  const chaveBoost = chave
    ? Prisma.sql`+ (CASE WHEN upper(p.identifier) = upper(${chave.identificador}) AND i.sequence_id = ${chave.sequencial} THEN 100 ELSE 0 END)`
    : Prisma.empty;

  // "500/2026", "500 2026" and "5002026" look for the "500-2026" that is stored.
  const grafiaCanonica = grafiaCanonicaDoNumeroLegado(q);
  const varianteLegadaBranch = grafiaCanonica
    ? Prisma.sql`
        UNION
        SELECT i.id FROM issues i
         WHERE i.deleted_at IS NULL AND i.is_draft = false
           AND i.legacy_ticket_number ILIKE '%' || ${grafiaCanonica} || '%'`
    : Prisma.empty;
  const varianteLegadaBoost = grafiaCanonica
    ? Prisma.sql`+ (CASE WHEN i.legacy_ticket_number = ${grafiaCanonica} THEN 100 ELSE 0 END)`
    : Prisma.empty;

  // "12-2026", "12/2026", "122026": the yearly number, through the index
  // (workspace_id, ticket_year, ticket_sequence).
  const numero = parseNumeroDoChamado(q);
  const numeroBranch = numero
    ? Prisma.sql`
        UNION
        SELECT i.id FROM issues i
         WHERE i.workspace_id = ${workspaceId}::uuid
           AND i.deleted_at IS NULL AND i.is_draft = false
           AND i.ticket_year = ${numero.ano} AND i.ticket_sequence = ${numero.sequencial}`
    : Prisma.empty;
  const numeroBoost = numero
    ? Prisma.sql`+ (CASE WHEN i.ticket_year = ${numero.ano} AND i.ticket_sequence = ${numero.sequencial} THEN 200 ELSE 0 END)`
    : Prisma.empty;

  const ftsDoc = Prisma.raw(ISSUE_FTS_DOC_I);
  const titleDoc = Prisma.raw(ISSUE_TITLE_DOC_I);
  const commentDoc = Prisma.raw(COMMENT_FTS_DOC_C);
  const cfg = Prisma.raw(`'${PT_FTS_CONFIG}'`);

  return prisma.$queryRaw<ChamadoEncontrado[]>(Prisma.sql`
      WITH achados AS (
        SELECT i.id FROM issues i
         WHERE i.deleted_at IS NULL AND i.is_draft = false
           AND ${ftsDoc} @@ websearch_to_tsquery(${cfg}, ${q})
        UNION
        SELECT i.id FROM issues i
         WHERE i.deleted_at IS NULL AND i.is_draft = false
           AND (i.name % ${q} OR i.name ILIKE '%' || ${q} || '%')
        UNION
        SELECT i.id FROM issues i
         WHERE i.deleted_at IS NULL AND i.is_draft = false
           AND i.legacy_ticket_number ILIKE '%' || ${q} || '%'
        UNION
        SELECT c.issue_id FROM issue_comments c
         WHERE c.deleted_at IS NULL
           AND ${commentDoc} @@ websearch_to_tsquery(${cfg}, ${q})
        ${varianteLegadaBranch}
        ${chaveBranch}
        ${numeroBranch}
      )
      SELECT i.id, i.name, i.sequence_id, i.priority, i.legacy_ticket_number,
             CASE WHEN i.ticket_sequence IS NULL THEN NULL
                  ELSE i.ticket_sequence || '-' || i.ticket_year END AS ticket_number,
             s."group" AS state_group, s.name AS state_name,
             p.id AS project_id, p.identifier AS project_identifier, p.name AS project_name
      FROM issues i
      JOIN achados a ON a.id = i.id
      LEFT JOIN states s ON s.id = i.state_id
      LEFT JOIN projects p ON p.id = i.project_id
      WHERE i.workspace_id = ${workspaceId}::uuid
        AND i.deleted_at IS NULL
        AND i.is_draft = false
      ORDER BY (
        (CASE WHEN i.legacy_ticket_number = ${q} THEN 100 ELSE 0 END)
        + ts_rank(${titleDoc}, websearch_to_tsquery(${cfg}, ${q})) * 4
        + similarity(i.name, ${q}) * 2
        + (CASE WHEN i.name ILIKE '%' || ${q} || '%' THEN 1 ELSE 0 END)
        + similarity(coalesce(i.legacy_ticket_number,''), ${q})
        ${varianteLegadaBoost}
        ${chaveBoost}
        ${numeroBoost}
      ) DESC, i.updated_at DESC
      LIMIT ${limite}
    `);
}

/**
 * Searchable document of a page (alias `p`): title + text. It must be
 * identical, byte for byte, to the expression of `idx_pages_fts` for the index to apply.
 */
export const PAGE_FTS_DOC_P = `to_tsvector('${PT_FTS_CONFIG}', coalesce(p.name,'') || ' ' || coalesce(p.description_stripped,''))`;

/** The same expression without alias, used in index creation. */
const PAGE_FTS_DOC = PAGE_FTS_DOC_P.replace(/p\./g, "");

/** Size of the text snippet returned along with each page found. */
const TAMANHO_DO_TRECHO = 160;

/** A page returned by {@link findPaginas}. */
export type PaginaEncontrada = {
  id: string;
  name: string;
  parent_id: string | null;
  excerpt: string;
  project_ids: string[];
  project_identifiers: string[];
};

/**
 * Workspace page search: the wiki and system pages.
 *
 * It is the single source of search inside the wiki, the ⌘K palette (`/search/`) and the
 * global search (`/global-search/`). Whoever calls says what the person sees:
 *  - `includeWiki`: pages with no linked system (whoever has `wiki.view`);
 *  - `projectIds`: pages linked to these systems (the ones they participate in).
 * Another person's private page, archived or deleted never appears.
 *
 * Arms, as in the ticket search: text stemmed and accent-insensitive (FTS) and
 * title with typo tolerance (trigram and ILIKE).
 */
export async function findPaginas(params: {
  workspaceId: string;
  userId: string;
  termo: string;
  limite: number;
  includeWiki: boolean;
  projectIds: string[];
}): Promise<PaginaEncontrada[]> {
  const { workspaceId, userId, termo, limite, includeWiki, projectIds } = params;
  const q = termo.trim();
  if (!q) return [];

  const ftsDoc = Prisma.raw(PAGE_FTS_DOC_P);
  const cfg = Prisma.raw(`'${PT_FTS_CONFIG}'`);

  return prisma.$queryRaw<PaginaEncontrada[]>(Prisma.sql`
      WITH achados AS (
        SELECT p.id,
               ts_rank(to_tsvector(${cfg}, coalesce(p.name,'')), websearch_to_tsquery(${cfg}, ${q})) * 4
               + ts_rank(${ftsDoc}, websearch_to_tsquery(${cfg}, ${q}))
               + similarity(p.name, ${q}) * 2
               + (CASE WHEN p.name ILIKE '%' || ${q} || '%' THEN 1 ELSE 0 END) AS relevancia
          FROM pages p
         WHERE p.workspace_id = ${workspaceId}::uuid
           AND p.deleted_at IS NULL AND p.archived_at IS NULL
           AND (p.access = 0 OR p.owned_by_id = ${userId}::uuid)
           AND (${ftsDoc} @@ websearch_to_tsquery(${cfg}, ${q})
                OR p.name % ${q}
                OR p.name ILIKE '%' || ${q} || '%')
      )
      SELECT p.id, p.name, p.parent_id,
             left(coalesce(p.description_stripped, ''), ${TAMANHO_DO_TRECHO}) AS excerpt,
             coalesce(array_agg(pp.project_id::text) FILTER (WHERE pp.project_id IS NOT NULL), '{}') AS project_ids,
             coalesce(array_agg(pr.identifier) FILTER (WHERE pr.identifier IS NOT NULL), '{}') AS project_identifiers
        FROM pages p
        JOIN achados a ON a.id = p.id
        LEFT JOIN project_pages pp ON pp.page_id = p.id
        LEFT JOIN projects pr ON pr.id = pp.project_id
       GROUP BY p.id, p.name, p.parent_id, p.description_stripped, p.updated_at, a.relevancia
      HAVING (${includeWiki}::boolean AND count(pp.id) = 0)
          OR bool_or(pp.project_id = ANY(${projectIds}::uuid[]))
       ORDER BY a.relevancia DESC, p.updated_at DESC
       LIMIT ${limite}
    `);
}

/**
 * Pages THIS person can find: the wiki ones, if they have `wiki.view`, and those
 * of the systems they participate in. It is the cut for the palette and the global search.
 */
export async function findPaginasDaPessoa(params: {
  workspaceId: string;
  userId: string;
  termo: string;
  limite: number;
}): Promise<PaginaEncontrada[]> {
  const [includeWiki, projectIds] = await Promise.all([
    hasWorkspaceAction(params.workspaceId, params.userId, EProjectAction.WIKI_VIEW),
    findMemberProjectIds(params.workspaceId, params.userId),
  ]);
  return findPaginas({ ...params, includeWiki, projectIds });
}

// DDL statements, executed one at a time (CREATE INDEX cannot run inside a tx
// block alongside other statements, so we keep them separate and idempotent).
const STATEMENTS: string[] = [
  `CREATE EXTENSION IF NOT EXISTS pg_trgm`,
  `CREATE EXTENSION IF NOT EXISTS unaccent`,
  // Portuguese config that strips accents before stemming. to_tsvector with a
  // constant config is IMMUTABLE, so it is valid inside an index expression.
  `DO $$
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = '${PT_FTS_CONFIG}') THEN
       CREATE TEXT SEARCH CONFIGURATION ${PT_FTS_CONFIG} (COPY = portuguese);
       ALTER TEXT SEARCH CONFIGURATION ${PT_FTS_CONFIG}
         ALTER MAPPING FOR hword, hword_part, word WITH unaccent, portuguese_stem;
     END IF;
   END
   $$`,
  // Full-text GIN index over title + description + legacy ticket number.
  `CREATE INDEX IF NOT EXISTS idx_issues_fts ON issues USING gin (${ISSUE_FTS_DOC}) WHERE deleted_at IS NULL`,
  // Trigram indexes for typo tolerance on the short, high-signal fields.
  `CREATE INDEX IF NOT EXISTS idx_issues_name_trgm ON issues USING gin (name gin_trgm_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_legacy_trgm ON issues USING gin (legacy_ticket_number gin_trgm_ops)`,
  // Comment full-text + trigram so matches inside conversations surface too.
  `CREATE INDEX IF NOT EXISTS idx_comments_fts ON issue_comments USING gin (to_tsvector('${PT_FTS_CONFIG}', coalesce(comment_stripped,''))) WHERE deleted_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_comments_trgm ON issue_comments USING gin (comment_stripped gin_trgm_ops)`,
  // Resolution of "ESIC-150" → ticket (/browse/ route and search by identifier).
  // Without it, every notification link opened scans the whole ticket table.
  `CREATE INDEX IF NOT EXISTS idx_issues_project_sequence ON issues (project_id, sequence_id)`,
  // Search for pages (wiki and systems): title + text, and title with typo.
  `CREATE INDEX IF NOT EXISTS idx_pages_fts ON pages USING gin (${PAGE_FTS_DOC}) WHERE deleted_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_pages_name_trgm ON pages USING gin (name gin_trgm_ops)`,
];

const ANALYZE_STATEMENTS = [`ANALYZE issues`, `ANALYZE issue_comments`, `ANALYZE pages`];

export type EnsureSearchResult = {
  ok: boolean;
  applied: string[];
  errors: { statement: string; error: string }[];
};

/**
 * Create (if missing) every extension, config and index required by the search
 * endpoint, then refresh planner statistics. Idempotent and safe to re-run.
 *
 * @param analyze when false, skips the ANALYZE pass (used on cheap boot calls).
 */
export async function ensureSearchIndexes(analyze = true): Promise<EnsureSearchResult> {
  const result: EnsureSearchResult = { ok: true, applied: [], errors: [] };
  const stmts = analyze ? [...STATEMENTS, ...ANALYZE_STATEMENTS] : STATEMENTS;
  for (const stmt of stmts) {
    try {
      await prisma.$executeRawUnsafe(stmt);
      result.applied.push(stmt.split("\n")[0].trim());
    } catch (e: any) {
      result.ok = false;
      result.errors.push({ statement: stmt.split("\n")[0].trim(), error: e?.message ?? String(e) });
    }
  }
  return result;
}
