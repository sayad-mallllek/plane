/**
 * Store for the workspace wiki (pages without a system).
 *
 * It follows the system pages store contract (`IProjectPageStore`) because
 * the editor components (header, delete, realtime events) receive
 * the store type and call the same methods. Where the contract asks for `projectId`,
 * the wiki ignores it: the scope is the whole workspace.
 *
 * What only the wiki has: the tree (`fetchTree`, `treePages`), move/reorder
 * (`movePageInTree`) and the person's actions in the workspace (`setMinhasAcoes`), which
 * decide what the screen offers. The API is what really blocks.
 */
import { set, unset } from "lodash-es";
import { action, computed, makeObservable, observable, runInAction } from "mobx";
import { computedFn } from "mobx-utils";
import type { TPage, TPageFilters, TPageNavigationTabs } from "@plane/types";
import { filterPagesByPageType, getPageName, orderPages, shouldFilterPage } from "@plane/utils";
import type { RootStore } from "@/plane-web/store/root.store";
import { WorkspacePageService } from "@/services/page/workspace-page.service";
import type { IProjectPageStore } from "./project-page.store";
import type { TWorkspacePage } from "./workspace-page";
import { WorkspacePage } from "./workspace-page";

/** Keys of the matrix actions the wiki checks (same as the API catalog's). */
export const WIKI_ACTIONS = {
  VIEW: "wiki.view",
  EDIT: "wiki.edit",
  MANAGE_ALL: "page.manage.all",
} as const;

type TLoader = "init-loader" | "mutation-loader" | undefined;

export interface IWorkspacePageStore extends IProjectPageStore {
  service: WorkspacePageService;
  minhasAcoes: string[];
  canCurrentUserViewWiki: boolean;
  canCurrentUserEditWiki: boolean;
  canCurrentUserManageAllPages: boolean;
  treePages: TWorkspacePage[];
  archivedPages: TWorkspacePage[];
  setMinhasAcoes: (acoes: string[]) => void;
  fetchTree: (workspaceSlug: string) => Promise<TPage[] | undefined>;
  fetchArchived: (workspaceSlug: string) => Promise<TPage[] | undefined>;
  movePageInTree: (pageId: string, posicao: { parent_id: string | null; sort_order: number }) => Promise<void>;
}

const ERRO_DA_LISTA = { title: "Failed", description: "Could not load the wiki. Please try again." };
const ERRO_DA_PAGINA = { title: "Failed", description: "Could not load the page. Please try again." };
const ERRO_AO_CRIAR = { title: "Failed", description: "Could not create the page. Please try again." };
const ERRO_AO_EXCLUIR = { title: "Failed", description: "Could not delete the page. Please try again." };

export class WorkspacePageStore implements IWorkspacePageStore {
  loader: TLoader = "init-loader";
  data: Record<string, TWorkspacePage> = {};
  error: { title: string; description: string } | undefined = undefined;
  filters: TPageFilters = { searchQuery: "", sortKey: "updated_at", sortBy: "desc" };
  minhasAcoes: string[] = [];
  service = new WorkspacePageService();

  constructor(private store: RootStore) {
    makeObservable(this, {
      loader: observable.ref,
      data: observable,
      error: observable,
      filters: observable,
      minhasAcoes: observable.ref,
      isAnyPageAvailable: computed,
      canCurrentUserCreatePage: computed,
      canCurrentUserViewWiki: computed,
      canCurrentUserEditWiki: computed,
      canCurrentUserManageAllPages: computed,
      treePages: computed,
      archivedPages: computed,
      setMinhasAcoes: action,
      updateFilters: action,
      clearAllFilters: action,
      fetchPagesList: action,
      fetchTree: action,
      fetchArchived: action,
      fetchPageDetails: action,
      createPage: action,
      removePage: action,
      movePage: action,
      movePageInTree: action,
    });
  }

  // ── permissions (what to show) ────────────────────────────────────────────

  setMinhasAcoes = (acoes: string[]) => {
    this.minhasAcoes = acoes;
  };

  get canCurrentUserViewWiki() {
    return this.minhasAcoes.includes(WIKI_ACTIONS.VIEW);
  }

  get canCurrentUserEditWiki() {
    return this.minhasAcoes.includes(WIKI_ACTIONS.EDIT);
  }

  get canCurrentUserManageAllPages() {
    return this.minhasAcoes.includes(WIKI_ACTIONS.MANAGE_ALL);
  }

  get canCurrentUserCreatePage() {
    return this.canCurrentUserEditWiki;
  }

  // ── leitura ───────────────────────────────────────────────────────────────

  get isAnyPageAvailable() {
    if (this.loader) return true;
    return Object.keys(this.data).length > 0;
  }

  /** Active wiki pages: the sidebar builds the tree with `buildWikiTree`. */
  get treePages() {
    return Object.values(this.data).filter((page) => !page.archived_at && !page.deleted_at);
  }

  get archivedPages() {
    return Object.values(this.data).filter((page) => !!page.archived_at && !page.deleted_at);
  }

  getPageById = computedFn((pageId: string) => this.data?.[pageId] || undefined);

  getCurrentProjectPageIdsByTab = computedFn((pageType: TPageNavigationTabs) =>
    filterPagesByPageType(pageType, Object.values(this.data)).map((page) => page.id as string)
  );

  getCurrentProjectPageIds = computedFn((_projectId: string) => Object.keys(this.data));

  getCurrentProjectFilteredPageIdsByTab = computedFn((pageType: TPageNavigationTabs) => {
    const busca = this.filters.searchQuery.toLowerCase();
    const filtradas = filterPagesByPageType(pageType, Object.values(this.data)).filter(
      (page) => getPageName(page.name).toLowerCase().includes(busca) && shouldFilterPage(page, this.filters.filters)
    );
    return orderPages(filtradas, this.filters.sortKey, this.filters.sortBy).map((page) => page.id as string);
  });

  updateFilters = <T extends keyof TPageFilters>(filterKey: T, filterValue: TPageFilters[T]) => {
    runInAction(() => set(this.filters, [filterKey], filterValue));
  };

  clearAllFilters = () => runInAction(() => set(this.filters, ["filters"], {}));

  /** Saves the page in the store: updates the existing instance or creates a new one. */
  private upsertPage = (page: TPage, shouldUpdateName = true) => {
    if (!page?.id) return;
    const existente = this.getPageById(page.id);
    if (existente) {
      existente.mutateProperties(page, shouldUpdateName);
      return;
    }
    set(this.data, [page.id], new WorkspacePage(this.store, page));
  };

  private async load<T>(call: () => Promise<T>, erro: { title: string; description: string }) {
    runInAction(() => {
      this.loader = Object.keys(this.data).length ? "mutation-loader" : "init-loader";
      this.error = undefined;
    });
    try {
      return await call();
    } catch (error) {
      runInAction(() => {
        this.error = erro;
      });
      throw error;
    } finally {
      runInAction(() => {
        this.loader = undefined;
      });
    }
  }

  fetchTree = async (workspaceSlug: string) => {
    if (!workspaceSlug) return undefined;
    return this.load(async () => {
      const pages = await this.service.fetchTree(workspaceSlug);
      runInAction(() => {
        // An active page that did not come back was archived along with its parent, deleted or
        // became private: it leaves the tree.
        const ativas = new Set(pages.map((page) => page.id));
        this.treePages
          .filter((page) => page.id && !ativas.has(page.id))
          .forEach((page) => unset(this.data, [page.id as string]));
        // The name is not overwritten: whoever is typing the title does not lose the text.
        pages.forEach((page) => this.upsertPage(page, false));
      });
      return pages;
    }, ERRO_DA_LISTA);
  };

  fetchArchived = async (workspaceSlug: string) => {
    if (!workspaceSlug) return undefined;
    return this.load(async () => {
      const pages = await this.service.fetchArchived(workspaceSlug);
      runInAction(() => pages.forEach((page) => this.upsertPage(page, false)));
      return pages;
    }, ERRO_DA_LISTA);
  };

  /** Page store contract: in the wiki, "the list" is the whole tree. */
  fetchPagesList = async (workspaceSlug: string, _projectId?: string, pageType?: TPageNavigationTabs) =>
    pageType === "archived" ? this.fetchArchived(workspaceSlug) : this.fetchTree(workspaceSlug);

  fetchPageDetails = async (workspaceSlug: string, _projectId: string, pageId: string) => {
    if (!workspaceSlug || !pageId) return undefined;
    return this.load(async () => {
      const page = await this.service.fetchById(workspaceSlug, pageId);
      runInAction(() => this.upsertPage(page));
      return page;
    }, ERRO_DA_PAGINA);
  };

  createPage = async (pageData: Partial<TPage>) => {
    const { workspaceSlug } = this.store.router;
    if (!workspaceSlug) return undefined;
    return this.load(async () => {
      const page = await this.service.create(workspaceSlug, pageData);
      runInAction(() => this.upsertPage(page));
      return page;
    }, ERRO_AO_CRIAR);
  };

  /**
   * Deleting detaches the children (the API moves them up to the root): the store does the same
   * so the tree does not hide the children until the next reload.
   */
  removePage = async ({ pageId, shouldSync = true }: { pageId: string; shouldSync?: boolean }) => {
    const { workspaceSlug } = this.store.router;
    if (!workspaceSlug || !pageId) return undefined;
    try {
      if (shouldSync) await this.service.remove(workspaceSlug, pageId);
      runInAction(() => {
        Object.values(this.data)
          .filter((page) => page.parent_id === pageId)
          .forEach((page) => page.mutateProperties({ parent_id: null }));
        unset(this.data, [pageId]);
        if (this.store.favorite.entityMap[pageId]) this.store.favorite.removeFavoriteFromStore(pageId);
      });
    } catch (error) {
      runInAction(() => {
        this.error = ERRO_AO_EXCLUIR;
      });
      throw error;
    }
  };

  /** "Move to another system" does not apply to the wiki (see `WorkspacePage.canCurrentUserMovePage`). */
  movePage = async () => undefined;

  /**
   * Move in the tree (another parent) and reorder (another position among siblings). The
   * screen changes immediately; if the API refuses, the previous position comes back.
   */
  movePageInTree = async (pageId: string, posicao: { parent_id: string | null; sort_order: number }) => {
    const { workspaceSlug } = this.store.router;
    const page = this.getPageById(pageId);
    if (!page || !workspaceSlug) return;
    const anterior = { parent_id: page.parent_id ?? null, sort_order: page.sort_order ?? 0 };
    page.mutateProperties(posicao);
    try {
      // Only the position goes in the PATCH: `BasePage.update` sends the whole page.
      await this.service.update(workspaceSlug, pageId, posicao);
    } catch (error) {
      runInAction(() => page.mutateProperties(anterior));
      throw error;
    }
  };
}
