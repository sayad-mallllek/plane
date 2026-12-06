/**
 * Rules of the page hierarchy (`pages.parent_id`), used by the system
 * pages and by the workspace wiki. Only data and rule: who decides the scope (which
 * wiki, which system) is the pages module, which passes the filter ready.
 *
 * What lives here:
 *  - the subtree of a page (it and all its live descendants);
 *  - parent validation: it must exist in the SAME scope and cannot be the
 *    page itself nor a descendant of it (a cycle makes the whole subtree vanish
 *    from the screen, because none of them ever becomes a root);
 *  - the position of a new page, after its siblings;
 *  - archiving and restoring taking the subtree along, as Django did
 *    (`unarchive_archive_page_and_descendants`);
 *  - detaching the children of a deleted page.
 */
import prisma from "@db";

/** Tree rule error. The app's `errorHandler` responds with this status. */
export class ArvoreDePaginasError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Gap between new siblings: leaves room to reorder between two without renumbering. */
export const SORT_ORDER_STEP = 10_000;

/** Prisma filter for "pages in this scope" (workspace wiki or a system). */
export type EscopoDaArvore = Record<string, unknown>;

/** Ids of the page and all its live descendants, the page itself first. */
export async function findSubarvore(pageId: string): Promise<string[]> {
  const linhas = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE descendentes AS (
      SELECT id FROM pages WHERE id = ${pageId}::uuid
      UNION ALL
      SELECT p.id FROM pages p JOIN descendentes d ON p.parent_id = d.id WHERE p.deleted_at IS NULL
    )
    SELECT id FROM descendentes
  `;
  return linhas.map((l) => l.id);
}

/**
 * Checks the requested parent for the page. A null or missing `parentId` is "root" and
 * always holds. A missing `pageId` is creation: there is no subtree to check.
 */
export async function requireParentValido(params: {
  escopo: EscopoDaArvore;
  parentId: string | null | undefined;
  pageId?: string;
}): Promise<void> {
  const { escopo, parentId, pageId } = params;
  if (!parentId) return;

  const pai = await prisma.page.findFirst({ where: { ...escopo, id: parentId }, select: { id: true } });
  if (!pai) throw new ArvoreDePaginasError("The parent page was not found in this workspace.");
  if (!pageId) return;

  const descendentes = await findSubarvore(pageId);
  if (descendentes.includes(parentId)) {
    throw new ArvoreDePaginasError("A page cannot be placed inside itself.");
  }
}

/** Position for a new page: after the last sibling of the same parent. */
export async function getNextSortOrder(workspaceId: string, parentId: string | null): Promise<number> {
  const ultima = await prisma.page.aggregate({
    where: { workspaceId, parentId, deletedAt: null },
    _max: { sortOrder: true },
  });
  return (ultima._max.sortOrder ?? 0) + SORT_ORDER_STEP;
}

/** Archives the page and the whole descendant tree (or restores, with `null`). */
export async function setArchivedSubarvore(pageId: string, archivedAt: Date | null): Promise<void> {
  const ids = await findSubarvore(pageId);
  await prisma.page.updateMany({ where: { id: { in: ids } }, data: { archivedAt } });
}

/**
 * Restoring the child of a parent that is still archived detaches it from the parent: stuck to
 * it, it would return to a tree where no ancestor appears.
 */
export async function detachFromParentArquivado(page: { id: string; parentId: string | null }): Promise<void> {
  if (!page.parentId) return;
  const pai = await prisma.page.findUnique({ where: { id: page.parentId }, select: { archivedAt: true } });
  if (!pai?.archivedAt) return;
  await prisma.page.update({ where: { id: page.id }, data: { parentId: null } });
}

/** Deleting does not take the children: they go up to the root, as in Django. */
export function detachFilhas(pageId: string) {
  return prisma.page.updateMany({ where: { parentId: pageId, deletedAt: null }, data: { parentId: null } });
}
