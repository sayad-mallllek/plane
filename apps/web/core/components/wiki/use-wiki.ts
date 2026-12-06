/**
 * Hooks for the workspace wiki. Screens do not call the service or store directly:
 * they read the tree, archived pages, search, and what the user can do from here.
 */
import { useEffect } from "react";
import useSWR from "swr";
import type { TWikiSearchResult } from "@plane/types";
import useDebounce from "@/hooks/use-debounce";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
import { EPageStoreType, usePageStore } from "@/plane-web/hooks/store";

export const WIKI_STORE = EPageStoreType.WORKSPACE;

/** Typing delay before querying the wiki search. */
const ESPERA_DA_BUSCA_MS = 300;

/**
 * What the user can do in the wiki (`wiki.view`, `wiki.edit`, `page.manage.all`).
 * Brings the actions into the store, which pages query to decide what to show.
 */
export function useWikiAcoes(workspaceSlug: string | undefined) {
  const { setMinhasAcoes, canCurrentUserViewWiki, canCurrentUserEditWiki } = usePageStore(WIKI_STORE);
  const { data, isLoading, error } = useMyWorkspaceActions(workspaceSlug);

  // Syncs the store with the API response; this is not data loading.
  useEffect(() => {
    setMinhasAcoes(data?.permissions ?? []);
  }, [data, setMinhasAcoes]);

  return { canView: canCurrentUserViewWiki, canEdit: canCurrentUserEditWiki, isLoading: isLoading || !data, error };
}

/** The wiki tree (active pages the user can see). */
export function useWikiTree(workspaceSlug: string | undefined, enabled = true) {
  const { fetchTree, treePages } = usePageStore(WIKI_STORE);
  const chave = workspaceSlug && enabled ? `WIKI_TREE_${workspaceSlug}` : null;
  const { error, isLoading, isValidating, mutate } = useSWR(chave, () => fetchTree(workspaceSlug as string), {
    revalidateOnFocus: true,
  });
  return { data: treePages, error, isLoading, isFetching: isValidating, refetch: mutate };
}

/** Archived wiki pages, loaded only when the section is opened. */
export function useWikiArchived(workspaceSlug: string | undefined, enabled: boolean) {
  const { fetchArchived, archivedPages } = usePageStore(WIKI_STORE);
  const chave = workspaceSlug && enabled ? `WIKI_ARCHIVED_${workspaceSlug}` : null;
  const { error, isLoading, isValidating, mutate } = useSWR(chave, () => fetchArchived(workspaceSlug as string));
  return { data: archivedPages, error, isLoading, isFetching: isValidating, refetch: mutate };
}

/** Search in the title and text of wiki pages. */
export function useWikiSearch(workspaceSlug: string | undefined, termo: string) {
  const { service } = usePageStore(WIKI_STORE);
  const termoFinal = useDebounce(termo.trim(), ESPERA_DA_BUSCA_MS);
  const chave = workspaceSlug && termoFinal ? ["WIKI_SEARCH", workspaceSlug, termoFinal] : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<TWikiSearchResult[]>(chave, () =>
    service.search(workspaceSlug as string, termoFinal)
  );
  return {
    data: data ?? [],
    error,
    isLoading: isLoading || termo.trim() !== termoFinal,
    isFetching: isValidating,
    refetch: mutate,
  };
}
