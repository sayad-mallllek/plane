/**
 * Workspace wiki: pure rules of the page tree.
 *
 * The API returns the whole wiki as a flat list (`parent_id`, `sort_order`).
 * The hierarchy is built here, once, and every screen (sidebar, "move
 * to", breadcrumb trail) reads from here, instead of each one walking the list.
 */

/** The minimum of a page that the tree needs. */
export type TWikiTreePage = {
  id?: string | undefined;
  parent_id?: string | null;
  sort_order?: number;
};

export type TWikiTreeNode<T extends TWikiTreePage> = {
  page: T;
  children: TWikiTreeNode<T>[];
};

/** Position of someone entering with no siblings, and the step before/after an end. */
const SORT_ORDER_INICIAL = 65_535;
const SORT_ORDER_PASSO = 10_000;

const bySortOrder = <T extends TWikiTreePage>(a: TWikiTreeNode<T>, b: TWikiTreeNode<T>) =>
  (a.page.sort_order ?? 0) - (b.page.sort_order ?? 0);

/** The parent is in the list and does not lead to a cycle (going up through the parent, the page does not reappear). */
const hasMaeValida = <T extends TWikiTreePage>(page: T, porId: Map<string, T>): boolean => {
  const visitadas = new Set<string | undefined>([page.id]);
  let atual = page.parent_id ? porId.get(page.parent_id) : undefined;
  while (atual) {
    if (visitadas.has(atual.id)) return false;
    visitadas.add(atual.id);
    atual = atual.parent_id ? porId.get(atual.parent_id) : undefined;
  }
  return !!page.parent_id && porId.has(page.parent_id);
};

/**
 * Builds the tree. A page whose parent did not come in the list (archived, private to
 * another person) or that is in a cycle goes up to the root: vanishing from the screen is worse.
 */
export function buildWikiTree<T extends TWikiTreePage>(todas: T[]): TWikiTreeNode<T>[] {
  const pages = todas.filter((page) => !!page.id);
  const porId = new Map(pages.map((page) => [page.id as string, page]));
  const nos = new Map(pages.map((page) => [page.id as string, { page, children: [] as TWikiTreeNode<T>[] }]));
  const raiz: TWikiTreeNode<T>[] = [];

  for (const page of pages) {
    const no = nos.get(page.id as string)!;
    const mae = hasMaeValida(page, porId) ? nos.get(page.parent_id!) : undefined;
    (mae ? mae.children : raiz).push(no);
  }

  const sortRecursivo = (lista: TWikiTreeNode<T>[]): TWikiTreeNode<T>[] => {
    lista.sort(bySortOrder);
    lista.forEach((no) => sortRecursivo(no.children));
    return lista;
  };
  return sortRecursivo(raiz);
}

/** `sort_order` to sit between two siblings (either one may be missing). */
export function getSortOrderBetween(antes: number | undefined, depois: number | undefined): number {
  if (antes !== undefined && depois !== undefined) return (antes + depois) / 2;
  if (antes !== undefined) return antes + SORT_ORDER_PASSO;
  if (depois !== undefined) return depois - SORT_ORDER_PASSO;
  return SORT_ORDER_INICIAL;
}

/** Ids of the page and all its descendants in the list. */
const getSubarvoreIds = <T extends TWikiTreePage>(pages: T[], pageId: string): Set<string | undefined> => {
  const ids = new Set<string | undefined>([pageId]);
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    for (const page of pages) {
      if (page.parent_id && ids.has(page.parent_id) && !ids.has(page.id)) {
        ids.add(page.id);
        cresceu = true;
      }
    }
  }
  return ids;
};

/** Valid "move to" destinations: everything except the page itself and its descendants. */
export function getWikiMoveTargets<T extends TWikiTreePage>(pages: T[], pageId: string): T[] {
  const bloqueadas = getSubarvoreIds(pages, pageId);
  return pages.filter((page) => !bloqueadas.has(page.id));
}

/** Ancestors of the page, from the top down to the direct parent (the breadcrumb trail). */
export function getWikiPageAncestors<T extends TWikiTreePage>(pages: T[], pageId: string): T[] {
  const porId = new Map(pages.map((page) => [page.id, page]));
  const ancestrais: T[] = [];
  const visitadas = new Set<string | undefined>([pageId]);
  let mae = porId.get(pageId)?.parent_id ? porId.get(porId.get(pageId)!.parent_id!) : undefined;
  while (mae && !visitadas.has(mae.id)) {
    ancestrais.unshift(mae);
    visitadas.add(mae.id);
    mae = mae.parent_id ? porId.get(mae.parent_id) : undefined;
  }
  return ancestrais;
}

/**
 * Address of a page on screen: a system page opens in its system (the current one,
 * when it is in it); one without a system belongs to the wiki.
 */
export function getPaginaPath(args: {
  workspaceSlug: string;
  pageId: string;
  projectIds?: string[] | null;
  currentProjectId?: string | null;
}): string {
  const { workspaceSlug, pageId, projectIds, currentProjectId } = args;
  const sistemas = projectIds ?? [];
  const sistema = currentProjectId && sistemas.includes(currentProjectId) ? currentProjectId : sistemas[0];
  if (!sistema) return `/${workspaceSlug}/wiki/${pageId}`;
  return `/${workspaceSlug}/projects/${sistema}/pages/${pageId}`;
}
