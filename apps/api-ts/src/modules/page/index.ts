import Elysia from "elysia";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { paginate } from "@utils/pagination";
import { getProjectOrFail, getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";
import { EProjectAction, hasWorkspaceAction, requireWorkspaceAction } from "@utils/permission-checks";
import {
  detachFilhas,
  detachFromParentArquivado,
  findSubarvore,
  getNextSortOrder,
  requireParentValido,
  setArchivedSubarvore,
} from "@utils/arvore-de-paginas";
import { savePageVersion } from "@utils/versoes-da-pagina";
import { findPaginas } from "@utils/search";

/**
 * Minimal context the page handlers consume. Typing only what is used
 * allows registering the SAME function in both route trees (workspace and
 * project), which differ only by the extra `project_id` in `params`.
 */
type PageContext = {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  body: unknown;
  user: { id: string };
  set: { status?: number | string };
};

/**
 * Relations needed to serialize a page. `projects` is mandatory: the
 * frontend builds the URL of every following action (edit, lock, duplicate) from
 * `project_ids[0]`; without it the page even opens, but no button works.
 */
const PAGE_RELATIONS = {
  labels: { include: { label: true } },
  projects: true,
  children: { where: { deletedAt: null }, select: { id: true } },
} as const;

/** `UserFavorite.entityType` of pages — same value used by Django. */
const TIPO_FAVORITO_PAGINA = "page";

/** Reused empty set: avoids allocating a Set per serialized page. */
const SEM_FAVORITOS: ReadonlySet<string> = new Set();

/**
 * Page in the format the frontend consumes (`TPage`, snake_case). The raw
 * Prisma object arrives with `isLocked`/`descriptionHtml`/`ownedById`, which the UI reads as
 * `undefined` — lock, content and owner vanish from the screen.
 */
function serializePage(p: any, favoritas: ReadonlySet<string> = SEM_FAVORITOS) {
  return {
    id: p.id,
    name: p.name,
    access: p.access,
    color: p.color ?? "",
    description_html: p.descriptionHtml ?? "<p></p>",
    description_json: p.descriptionJson ?? undefined,
    description_stripped: p.descriptionStripped ?? "",
    is_locked: p.isLocked ?? false,
    is_global: p.isGlobal ?? false,
    is_favorite: favoritas.has(p.id),
    archived_at: p.archivedAt ?? null,
    deleted_at: p.deletedAt ?? undefined,
    owned_by: p.ownedById ?? null,
    created_by: p.createdById ?? null,
    updated_by: p.updatedById ?? p.createdById ?? null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    workspace: p.workspaceId,
    parent: p.parentId ?? null,
    parent_id: p.parentId ?? null,
    sort_order: p.sortOrder ?? 0,
    logo_props: p.logoProps ?? undefined,
    label_ids: (p.labels ?? []).map((l: any) => l.labelId ?? l.label?.id).filter(Boolean),
    project_ids: (p.projectPages ?? p.projects ?? []).map((pp: any) => pp.projectId).filter(Boolean),
    sub_pages_count: (p.children ?? []).length,
  };
}

/**
 * Version in the `TPageVersion` format. The history screen reads `description_html` and
 * `last_saved_at`; returning the raw Prisma object makes the version open blank.
 */
function serializePageVersion(v: any) {
  return {
    id: v.id,
    page: v.pageId,
    workspace: v.workspaceId,
    owned_by: v.ownedById ?? null,
    created_by: v.ownedById ?? null,
    updated_by: v.ownedById ?? null,
    last_saved_at: v.lastSavedAt,
    description_binary: null,
    description_html: v.descriptionHtml ?? "<p></p>",
    description_json: v.descriptionJson ?? undefined,
    description_stripped: v.descriptionStripped ?? "",
    created_at: v.createdAt,
    updated_at: v.createdAt,
    deleted_at: null,
  };
}

/** What the route does with the page: read or write. Decides the action required on the wiki. */
type Acesso = "read" | "write";

/**
 * The two page route trees, as strategies. They differ in three points:
 *  - who can (`authorize`): in the system, take part in it; in the wiki, the matrix
 *    action (`wiki.view` to read, `wiki.edit` to write);
 *  - what is seen (`filtro`): in the system, the pages linked to it; in the
 *    wiki, those WITHOUT a link to a system and, among them, the public ones or the person's own;
 *  - which systems a new page links to (`vinculos`).
 * Scope comes only from the URL: the body does not choose the system (before, `project_ids` in the
 * body linked the page to any system, without checking participation).
 */
type EscopoStrategy = {
  authorize: (workspaceId: string, params: Record<string, string>, userId: string, acesso: Acesso) => Promise<unknown>;
  filtro: (workspaceId: string, params: Record<string, string>, userId: string) => Record<string, unknown>;
  vinculos: (params: Record<string, string>) => string[];
};

const ACAO_DA_WIKI: Record<Acesso, EProjectAction> = {
  read: EProjectAction.WIKI_VIEW,
  write: EProjectAction.WIKI_EDIT,
};

const ESCOPO_DO_SISTEMA: EscopoStrategy = {
  authorize: (workspaceId, params, userId) =>
    getProjectOrFail(workspaceId, params.project_id, userId, { allowInstanceAdmin: true }),
  filtro: (workspaceId, params) => ({
    workspaceId,
    deletedAt: null,
    projects: { some: { projectId: params.project_id } },
  }),
  vinculos: (params) => [params.project_id],
};

const ESCOPO_DA_WIKI: EscopoStrategy = {
  authorize: (workspaceId, _params, userId, acesso) =>
    requireWorkspaceAction(workspaceId, userId, ACAO_DA_WIKI[acesso]),
  filtro: (workspaceId, _params, userId) => ({
    workspaceId,
    deletedAt: null,
    projects: { none: {} },
    OR: [{ access: 0 }, { ownedById: userId }],
  }),
  vinculos: () => [],
};

const pickEscopo = (params: Record<string, string>): EscopoStrategy =>
  params.project_id ? ESCOPO_DO_SISTEMA : ESCOPO_DA_WIKI;

/**
 * Authorizes the request in the scope it arrived in and returns the filter of the
 * pages it sees. Returns `isAdmin` because the UI allows lock/archive/
 * delete for the owner OR for whoever has `page.manage.all`; without that the admin would see
 * the button and get a 403.
 */
async function resolveScope(params: Record<string, string>, userId: string, acesso: Acesso) {
  const ws = await getWorkspaceOrFail(params.slug);
  await requireWorkspaceMember(ws.id, userId);
  const escopo = pickEscopo(params);
  await escopo.authorize(ws.id, params, userId, acesso);
  return {
    ws,
    filtro: escopo.filtro(ws.id, params, userId),
    vinculos: escopo.vinculos(params),
    isAdmin: await hasWorkspaceAction(ws.id, userId, EProjectAction.PAGE_MANAGE_ALL),
  };
}

/** Loads the page with the serialization relations, tied to the URL scope. */
function loadPageOrFail(filtro: Record<string, unknown>, pageId: string) {
  return prisma.page.findFirstOrThrow({
    where: { ...filtro, id: pageId },
    include: PAGE_RELATIONS,
  });
}

/** Page favorite key: one record per (user, page). */
function chaveFavorita(workspaceId: string, pageId: string, userId: string) {
  return { workspaceId, userId, entityType: TIPO_FAVORITO_PAGINA, entityId: pageId };
}

/**
 * Which of the given pages the user marked as favorites. `is_favorite`
 * was always `false`: the star cleared itself on every reload of the listing.
 */
async function favoritasDoUsuario(userId: string, pageIds: string[]): Promise<ReadonlySet<string>> {
  if (!pageIds.length) return SEM_FAVORITOS;
  const favoritos = await prisma.userFavorite.findMany({
    where: { userId, entityType: TIPO_FAVORITO_PAGINA, entityId: { in: pageIds }, deletedAt: null },
    select: { entityId: true },
  });
  return new Set(favoritos.map((f) => f.entityId));
}

/** Serializes a page, first resolving whether it is a favorite of the user. */
async function serializePageForUser(page: any, userId: string) {
  return serializePage(page, await favoritasDoUsuario(userId, [page.id]));
}

/** Serializes a list with a single favorites query for all of them. */
async function serializePagesForUser(pages: any[], userId: string) {
  const favoritas = await favoritasDoUsuario(
    userId,
    pages.map((p) => p.id)
  );
  return pages.map((p) => serializePage(p, favoritas));
}

/** Applies a patch and returns the page in the frontend format right away. */
async function savePage(pageId: string, data: any, userId: string) {
  const page = await prisma.page.update({ where: { id: pageId }, data, include: PAGE_RELATIONS });
  return serializePageForUser(page, userId);
}

const HTML_TAGS = /<[^>]+>/g;

/** Only the owner or whoever has `page.manage.all` touches the page lifecycle. */
function canManage(page: { ownedById: string }, userId: string, isAdmin: boolean) {
  return page.ownedById === userId || isAdmin;
}

/** Filter for "archived or not" of the listings. */
const filtroDeArquivo = (arquivadas: boolean) => ({ archivedAt: arquivadas ? { not: null } : null });

/** Tree order: the position among siblings, and the oldest first on a tie. */
const ORDEM_DA_ARVORE = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];

/**
 * PATCH fields of the page and how each becomes a column. `parent_id` and
 * `sort_order` are the move and the reorder of the tree.
 */
const CAMPOS_DO_PATCH: Record<string, (valor: any) => Record<string, unknown>> = {
  name: (valor) => ({ name: valor }),
  description_html: (valor) => ({
    descriptionHtml: valor,
    descriptionStripped: String(valor).replace(HTML_TAGS, ""),
  }),
  description: (valor) => ({ descriptionJson: valor }),
  access: (valor) => ({ access: valor }),
  color: (valor) => ({ color: valor }),
  sort_order: (valor) => ({ sortOrder: Number(valor) }),
  parent_id: (valor) => ({ parentId: valor ?? null }),
};

function buildPatchData(corpo: Record<string, unknown>, userId: string) {
  const colunas = Object.entries(CAMPOS_DO_PATCH)
    .filter(([campo]) => corpo[campo] !== undefined)
    .map(([campo, paraColuna]) => paraColuna(corpo[campo]));
  return Object.assign({ updatedById: userId }, ...colunas);
}

/** The frontend sends the parent as `parent_id`; old calls, as `parent`. */
const readParentId = (corpo: Record<string, any>): string | null => corpo.parent_id ?? corpo.parent ?? null;

// ── Handlers ────────────────────────────────────────────────────────────────
// Each handler is registered in BOTH route trees (workspace wiki and system).

async function listWorkspacePages({ params, query, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const where: any = { ...filtro, ...filtroDeArquivo(query.archived === "true") };
  return paginate({
    query: (skip, take) =>
      prisma.page.findMany({ where, skip, take, include: PAGE_RELATIONS, orderBy: { updatedAt: "desc" } }),
    count: () => prisma.page.count({ where }),
    cursor: query.cursor,
    transform: (items) => serializePagesForUser(items, user.id),
  });
}

/**
 * `ProjectPageService.fetchAll` iterates the return with `for..of` and types it as
 * `TPage[]`: here the response is a plain list of serialized pages, not the paginated
 * envelope (which the UI cannot walk through).
 */
async function listProjectPages({ params, query, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const pages = await prisma.page.findMany({
    where: { ...filtro, ...filtroDeArquivo(query.archived === "true") },
    include: PAGE_RELATIONS,
    orderBy: { updatedAt: "desc" },
  });
  return serializePagesForUser(pages, user.id);
}

/**
 * Wiki tree: ALL active pages the person sees, in a plain list
 * with `parent_id` and `sort_order`. The screen builds the hierarchy; a single list avoids
 * one request per level when opening the sidebar.
 */
async function listWikiTree({ params, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const pages = await prisma.page.findMany({
    where: { ...filtro, archivedAt: null },
    include: PAGE_RELATIONS,
    orderBy: ORDEM_DA_ARVORE,
  });
  return serializePagesForUser(pages, user.id);
}

/** Search inside the wiki: title and text of the pages the person sees. */
async function searchWiki({ params, query, user }: PageContext) {
  const { ws } = await resolveScope(params, user.id, "read");
  const achadas = await findPaginas({
    workspaceId: ws.id,
    userId: user.id,
    termo: query.search ?? query.q ?? "",
    limite: 50,
    includeWiki: true,
    projectIds: [],
  });
  return achadas.map(({ id, name, parent_id, excerpt }) => ({ id, name, parent_id, excerpt }));
}

/**
 * `ProjectPageService.fetchArchived` feeds the "Archived" tab and types the
 * return as `TPage[]`: the call does not pass `?archived=true`, the filter is the
 * route itself. A paginated envelope here would leave the tab empty.
 */
async function listArchivedPages({ params, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const pages = await prisma.page.findMany({
    where: { ...filtro, ...filtroDeArquivo(true) },
    include: PAGE_RELATIONS,
    orderBy: { archivedAt: "desc" },
  });
  return serializePagesForUser(pages, user.id);
}

/**
 * `ProjectPageService.fetchFavorites`, also typed as `TPage[]`. Only active
 * pages: archiving removes the favorite, as in Django.
 */
async function listFavoritePages({ params, user }: PageContext) {
  const { ws, filtro } = await resolveScope(params, user.id, "read");
  const favoritos = await prisma.userFavorite.findMany({
    where: { workspaceId: ws.id, userId: user.id, entityType: TIPO_FAVORITO_PAGINA, deletedAt: null },
    select: { entityId: true },
    orderBy: { sequence: "asc" },
  });
  const ids = favoritos.map((f) => f.entityId);
  if (!ids.length) return [];

  const pages = await prisma.page.findMany({
    where: { ...filtro, id: { in: ids }, archivedAt: null },
    include: PAGE_RELATIONS,
    orderBy: { updatedAt: "desc" },
  });
  const favoritas = new Set(ids);
  return pages.map((p) => serializePage(p, favoritas));
}

/**
 * Marks/unmarks the page as a favorite. A factory because the two ends only
 * differ by the final state: the frontend calls POST and DELETE on the same URL and
 * ignores the response body.
 */
const favoriteHandler =
  (favoritar: boolean) =>
  async ({ params, user, set }: PageContext) => {
    const { ws, filtro } = await resolveScope(params, user.id, "read");
    const page = await loadPageOrFail(filtro, params.page_id);
    await (favoritar ? markFavorita(ws.id, page, user.id) : unmarkFavorita(ws.id, page.id, user.id));
    set.status = 204;
    return null;
  };

/**
 * Idempotent and leaves no garbage: favoriting twice does not duplicate the row, and turning the
 * star on again reuses the record that DELETE merely marked as
 * deleted (otherwise each click would leave a dead row in `user_favorites`).
 */
async function markFavorita(workspaceId: string, page: { id: string; name: string }, userId: string) {
  const chave = chaveFavorita(workspaceId, page.id, userId);
  const existente = await prisma.userFavorite.findFirst({ where: chave, orderBy: { createdAt: "desc" } });
  if (existente?.deletedAt === null) return;
  if (existente) {
    await prisma.userFavorite.update({ where: { id: existente.id }, data: { deletedAt: null, name: page.name } });
    return;
  }
  await prisma.userFavorite.create({ data: { ...chave, name: page.name } });
}

/** Soft delete, as in the rest of the workspace favorites module. */
function unmarkFavorita(workspaceId: string, pageId: string, userId: string) {
  return prisma.userFavorite.updateMany({
    where: { ...chaveFavorita(workspaceId, pageId, userId), deletedAt: null },
    data: { deletedAt: new Date() },
  });
}

async function createPage({ params, body, user, set }: PageContext) {
  const { ws, filtro, vinculos } = await resolveScope(params, user.id, "write");
  const b = (body ?? {}) as any;
  const parentId = readParentId(b);
  await requireParentValido({ escopo: filtro, parentId });

  // The page is born WITHOUT a name and gets one when typed in the editor title: that is
  // how the "New page" button works, it sends only the `access`. Requiring a
  // name here returned 400 and no page was created.
  const page = await prisma.page.create({
    data: {
      workspaceId: ws.id,
      ownedById: user.id,
      name: typeof b.name === "string" ? b.name : "",
      descriptionHtml: b.description_html ?? "<p></p>",
      descriptionStripped: (b.description_html ?? "").replace(HTML_TAGS, ""),
      descriptionJson: b.description ?? null,
      access: b.access ?? 0,
      color: b.color ?? "",
      isGlobal: b.is_global ?? false,
      parentId,
      sortOrder: b.sort_order ?? (await getNextSortOrder(ws.id, parentId)),
      createdById: user.id,
    },
  });

  // In the system tree the link comes from the URL: without it the page disappears from the
  // listing. In the wiki there is no link at all.
  if (vinculos.length) {
    await prisma.projectPage.createMany({
      data: vinculos.map((pid) => ({ projectId: pid, pageId: page.id, workspaceId: ws.id })),
      skipDuplicates: true,
    });
  }

  set.status = 201;
  return serializePageForUser(await loadPageOrFail(filtro, page.id), user.id);
}

async function getPage({ params, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  return serializePageForUser(await loadPageOrFail(filtro, params.page_id), user.id);
}

async function updatePage({ params, body, user, set }: PageContext) {
  const { filtro, isAdmin } = await resolveScope(params, user.id, "write");
  const page = await loadPageOrFail(filtro, params.page_id);
  if (page.isLocked && !canManage(page, user.id, isAdmin)) {
    set.status = 403;
    return { detail: "The page is locked." };
  }

  const b = (body ?? {}) as Record<string, any>;
  if (b.parent_id !== undefined) await requireParentValido({ escopo: filtro, parentId: b.parent_id, pageId: page.id });

  await savePageVersion({ antes: page, htmlNovo: b.description_html, autorId: user.id });
  return savePage(page.id, buildPatchData(b, user.id), user.id);
}

/** Deleting does not take the children along: they go up to the root (as in Django). */
async function deletePage({ params, user, set }: PageContext) {
  const { filtro, isAdmin } = await resolveScope(params, user.id, "write");
  const page = await loadPageOrFail(filtro, params.page_id);
  if (!canManage(page, user.id, isAdmin)) {
    set.status = 403;
    return { detail: "Only the page owner can delete it." };
  }
  await detachFilhas(page.id);
  await prisma.page.update({ where: { id: page.id }, data: { deletedAt: new Date() } });
  set.status = 204;
  return null;
}

/** Factory of the lock handlers: changes only the stored value and the error message. */
const lockHandler =
  (locked: boolean) =>
  async ({ params, user, set }: PageContext) => {
    const { filtro, isAdmin } = await resolveScope(params, user.id, "write");
    const page = await loadPageOrFail(filtro, params.page_id);
    if (!canManage(page, user.id, isAdmin)) {
      set.status = 403;
      return {
        detail: locked ? "Only the page owner can lock it." : "Only the page owner can unlock it.",
      };
    }
    return savePage(page.id, { isLocked: locked }, user.id);
  };

/**
 * Archiving and restoring take the whole subtree: an active child under an
 * archived parent would end up outside the tree (none of its ancestors appears). Restoring the
 * child of a parent that remains archived detaches it from the parent.
 */
const archiveHandler =
  (archived: boolean) =>
  async ({ params, user, set }: PageContext) => {
    const { ws, filtro, isAdmin } = await resolveScope(params, user.id, "write");
    const page = await loadPageOrFail(filtro, params.page_id);
    if (!canManage(page, user.id, isAdmin)) {
      set.status = 403;
      return {
        detail: archived ? "Only the page owner can archive it." : "Only the page owner can restore it.",
      };
    }
    // An archived page leaves the favorites (same rule as Django): otherwise it
    // would stay listed in the sidebar pointing to an invisible item.
    if (archived) await unmarkFavorita(ws.id, page.id, user.id);
    if (!archived) await detachFromParentArquivado(page);
    await setArchivedSubarvore(page.id, archived ? new Date() : null);
    return serializePageForUser(await loadPageOrFail(filtro, page.id), user.id);
  };

async function updatePageAccess({ params, body, user, set }: PageContext) {
  const { filtro, isAdmin } = await resolveScope(params, user.id, "write");
  const page = await loadPageOrFail(filtro, params.page_id);
  if (!canManage(page, user.id, isAdmin)) {
    set.status = 403;
    return { detail: "Only the page owner can change the access." };
  }
  const access = Number((body as any)?.access ?? page.access);
  return savePage(page.id, { access, updatedById: user.id }, user.id);
}

async function listPageVersions({ params, user }: PageContext) {
  const { ws, filtro } = await resolveScope(params, user.id, "read");
  await loadPageOrFail(filtro, params.page_id);
  const versions = await prisma.pageVersion.findMany({
    where: { pageId: params.page_id, workspaceId: ws.id },
    orderBy: { lastSavedAt: "desc" },
  });
  // `fetchAllVersions` types the return as `TPageVersion[]`; the paginated envelope
  // would break the `.map` of the history timeline.
  return versions.map(serializePageVersion);
}

async function getPageVersion({ params, user }: PageContext) {
  const { ws, filtro } = await resolveScope(params, user.id, "read");
  await loadPageOrFail(filtro, params.page_id);
  return serializePageVersion(
    await prisma.pageVersion.findFirstOrThrow({
      where: { id: params.version_id, pageId: params.page_id, workspaceId: ws.id },
    })
  );
}

/**
 * The `live` server and the editor fallback ask for the Yjs document state in
 * pure binary (`Y.encodeStateAsUpdate`), not JSON. A page without binary answers
 * with an empty body on purpose: `apps/live` treats `byteLength === 0`
 * by rebuilding the Yjs from `description_html` and writing it back here.
 */
async function getPageDescription({ params, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const page = await loadPageOrFail(filtro, params.page_id);
  return new Response(page.descriptionBinary ?? new Uint8Array(), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="page_description.bin"',
    },
  });
}

/**
 * `TDocumentPayload.description_binary` travels in base64 (`live` generates it with
 * `convertBinaryDataToBase64String`); the column stores the decoded bytes.
 * Writing the raw string would make the next fetch's `Y.applyUpdate` blow up.
 */
function decodeBinario(valor: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (typeof valor !== "string") return undefined;
  return Uint8Array.from(Buffer.from(valor, "base64"));
}

/**
 * Writing the content, done almost always by `live`. The previous content becomes a
 * version (per editing session, see `@utils/versoes-da-pagina`).
 */
async function updatePageDescription({ params, body, user, set }: PageContext) {
  const { filtro, isAdmin } = await resolveScope(params, user.id, "write");
  const page = await loadPageOrFail(filtro, params.page_id);
  if (page.isLocked && !canManage(page, user.id, isAdmin)) {
    set.status = 403;
    return { detail: "The page is locked." };
  }

  const b = (body ?? {}) as any;
  const html: string = b.description_html ?? page.descriptionHtml;
  await savePageVersion({ antes: page, htmlNovo: b.description_html, autorId: user.id });
  await prisma.page.update({
    where: { id: page.id },
    data: {
      descriptionHtml: html,
      descriptionStripped: String(html).replace(HTML_TAGS, ""),
      descriptionJson: b.description_json ?? undefined,
      descriptionBinary: decodeBinario(b.description_binary),
      updatedById: user.id,
    },
  });
  set.status = 204;
  return null;
}

/** A `<mention-component …>` tag of the editor, with its attributes. */
const TAG_MENCAO = /<mention-component\b[^>]*>/gi;

/** Reads an attribute of the tag accepting single or double quotes. */
function atributo(tag: string, nome: string): string | undefined {
  return tag.match(new RegExp(`\\b${nome}=["']([^"']*)["']`, "i"))?.[1];
}

/**
 * Ids cited in the HTML, in order of appearance and without repetition. The mention lives
 * inside the content itself (`entity_identifier`/`entity_name`): there is no
 * page mentions table in the schema.
 */
function idsMencionados(html: string, tipo: string): string[] {
  const ids: string[] = [];
  for (const tag of html.match(TAG_MENCAO) ?? []) {
    if (atributo(tag, "entity_name") !== tipo) continue;
    const id = atributo(tag, "entity_identifier");
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Users mentioned in the page, in the `TUserMention` format that `live` uses
 * to swap the mention for the name when exporting the PDF. Without this route the export fell
 * into `recoverWithDefault([])` and the PDF came out with the raw UUID in place of the name.
 */
async function listPageMentions({ params, query, user }: PageContext) {
  const { filtro } = await resolveScope(params, user.id, "read");
  const page = await loadPageOrFail(filtro, params.page_id);

  const ids = idsMencionados(page.descriptionHtml ?? "", query.mention_type ?? "user_mention");
  if (!ids.length) return [];

  const usuarios = await prisma.user.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, displayName: true, avatarUrl: true, avatar: true },
  });
  const porId = new Map(usuarios.map((u) => [u.id, u]));
  // `flatMap` preserves the text order and discards ids that are not users
  // (a different `mention_type` from `user_mention` simply does not match here).
  return ids.flatMap((id) => {
    const u = porId.get(id);
    return u ? [{ id: u.id, display_name: u.displayName, avatar_url: u.avatarUrl ?? u.avatar ?? undefined }] : [];
  });
}

/**
 * Moves the page to a system (`ProjectPageService.move`). Also valid for
 * taking a page out of the wiki and bringing it to a system. Rules:
 * - the page now applies only at the destination: `project_ids[0]` builds every
 *   UI URL, and a remaining link on the old project would lead back there;
 * - the subtree goes along, preserving the internal hierarchy;
 * - the link to a parent that stayed behind is undone, as Django does when
 *   unarchiving a page whose parent remains archived.
 */
async function movePage({ params, body, user, set }: PageContext) {
  const { ws, filtro, isAdmin } = await resolveScope(params, user.id, "write");
  const page = await loadPageOrFail(filtro, params.page_id);
  if (!canManage(page, user.id, isAdmin)) {
    set.status = 403;
    return { detail: "Only the page owner can move it." };
  }

  const destino = (body as any)?.new_project_id;
  if (!destino) {
    set.status = 400;
    return { detail: "The destination project is required." };
  }
  await getProjectOrFail(ws.id, destino, user.id, { allowInstanceAdmin: true });

  const movidas = await findSubarvore(page.id);
  const soltarDoPai = page.parentId ? { parentId: null } : {};

  await prisma.$transaction([
    prisma.projectPage.deleteMany({ where: { pageId: { in: movidas } } }),
    prisma.projectPage.createMany({
      data: movidas.map((id) => ({ projectId: destino, pageId: id, workspaceId: ws.id })),
      skipDuplicates: true,
    }),
    prisma.page.update({ where: { id: page.id }, data: { ...soltarDoPai, updatedById: user.id } }),
  ]);

  const noDestino = ESCOPO_DO_SISTEMA.filtro(ws.id, { project_id: destino }, user.id);
  return serializePageForUser(await loadPageOrFail(noDestino, page.id), user.id);
}

async function duplicatePage({ params, user, set }: PageContext) {
  const { ws, filtro } = await resolveScope(params, user.id, "write");
  const original = await loadPageOrFail(filtro, params.page_id);
  // `descriptionBinary` is NOT copied on purpose (same decision as Django): the
  // Yjs document carries the editing history of the original, and `live` rebuilds
  // a clean state from the HTML on the first opening of the copy.
  const copy = await prisma.page.create({
    data: {
      workspaceId: ws.id,
      ownedById: user.id,
      createdById: user.id,
      name: `${original.name} (copy)`,
      descriptionHtml: original.descriptionHtml,
      descriptionStripped: original.descriptionStripped,
      descriptionJson: original.descriptionJson ?? undefined,
      access: original.access,
      color: original.color,
      isGlobal: original.isGlobal,
      parentId: original.parentId,
      sortOrder: original.sortOrder + 1,
    },
  });

  // The copy inherits the original's project links, otherwise it is born outside
  // any project listing and the user cannot find it.
  const links = await prisma.projectPage.findMany({
    where: { pageId: original.id },
    select: { projectId: true },
  });
  if (links.length) {
    await prisma.projectPage.createMany({
      data: links.map((l) => ({ projectId: l.projectId, pageId: copy.id, workspaceId: ws.id })),
      skipDuplicates: true,
    });
  }

  set.status = 201;
  return serializePageForUser(await loadPageOrFail(filtro, copy.id), user.id);
}

export const pageModule = new Elysia({ prefix: "/workspaces/:slug" })
  .use(authPlugin)

  // ── Workspace wiki (pages without a system) ──────────────────────────────────
  // The `/pages/` tree without a project IS the wiki: the `live` server and the editor talk
  // through it. The `/wiki/` routes are the ones only the wiki has (tree and search).

  .get("/wiki/pages/", listWikiTree)
  .get("/wiki/search/", searchWiki)
  .get("/pages/", listWorkspacePages)
  .post("/pages/", createPage)
  .get("/archived-pages/", listArchivedPages)
  .get("/favorite-pages/", listFavoritePages)
  .post("/favorite-pages/:page_id/", favoriteHandler(true))
  .delete("/favorite-pages/:page_id/", favoriteHandler(false))
  .get("/pages/:page_id/", getPage)
  .patch("/pages/:page_id/", updatePage)
  .delete("/pages/:page_id/", deletePage)
  .post("/pages/:page_id/access/", updatePageAccess)
  .post("/pages/:page_id/lock/", lockHandler(true))
  .delete("/pages/:page_id/lock/", lockHandler(false))
  .post("/pages/:page_id/archive/", archiveHandler(true))
  .delete("/pages/:page_id/archive/", archiveHandler(false))
  .get("/pages/:page_id/versions/", listPageVersions)
  .get("/pages/:page_id/versions/:version_id/", getPageVersion)
  .get("/pages/:page_id/description/", getPageDescription)
  .patch("/pages/:page_id/description/", updatePageDescription)
  .post("/pages/:page_id/description/", updatePageDescription)
  .get("/pages/:page_id/mentions/", listPageMentions)
  .post("/pages/:page_id/move/", movePage)
  .post("/pages/:page_id/duplicate/", duplicatePage)

  // ── Project-scoped pages ───────────────────────────────────────────────────
  // The frontend (ProjectPageService / ProjectPageVersionService) and the `live`
  // server always talk through this tree. They are the SAME handlers as the wiki
  // routes: the extra `project_id` in `params` picks the scope strategy in
  // `resolveScope`, and the listing is the only one that needs its own query.

  .get("/projects/:project_id/pages/", listProjectPages)
  .post("/projects/:project_id/pages/", createPage)
  .get("/projects/:project_id/archived-pages/", listArchivedPages)
  .get("/projects/:project_id/favorite-pages/", listFavoritePages)
  .post("/projects/:project_id/favorite-pages/:page_id/", favoriteHandler(true))
  .delete("/projects/:project_id/favorite-pages/:page_id/", favoriteHandler(false))
  .get("/projects/:project_id/pages/:page_id/", getPage)
  .patch("/projects/:project_id/pages/:page_id/", updatePage)
  .delete("/projects/:project_id/pages/:page_id/", deletePage)
  .post("/projects/:project_id/pages/:page_id/access/", updatePageAccess)
  .post("/projects/:project_id/pages/:page_id/lock/", lockHandler(true))
  .delete("/projects/:project_id/pages/:page_id/lock/", lockHandler(false))
  .post("/projects/:project_id/pages/:page_id/archive/", archiveHandler(true))
  .delete("/projects/:project_id/pages/:page_id/archive/", archiveHandler(false))
  .get("/projects/:project_id/pages/:page_id/versions/", listPageVersions)
  .get("/projects/:project_id/pages/:page_id/versions/:version_id/", getPageVersion)
  .get("/projects/:project_id/pages/:page_id/description/", getPageDescription)
  .patch("/projects/:project_id/pages/:page_id/description/", updatePageDescription)
  .post("/projects/:project_id/pages/:page_id/description/", updatePageDescription)
  .get("/projects/:project_id/pages/:page_id/mentions/", listPageMentions)
  .post("/projects/:project_id/pages/:page_id/move/", movePage)
  .post("/projects/:project_id/pages/:page_id/duplicate/", duplicatePage);
