/**
 * "All tickets" (11/23/2026): when the screen opens, the sector model is
 * reapplied while the first search is still in flight. The pagination options
 * were only saved when the response arrived, so changing the filter did not
 * redo the search and the list stayed unfiltered, with the chips on screen.
 */
import { describe, expect, it } from "bun:test";
import "@/lib/store-context";
import { WorkspaceIssues } from "@/store/issue/workspace/issue.store";

const OPCOES = { canGroup: true, perPageCount: 30 };

const buildStore = () => {
  const filtrosPedidos: string[] = [];
  let filtroAtual = "{}";
  const filterStore = {
    getFilterParams: () => ({ filters: filtroAtual }),
  };
  const store = new WorkspaceIssues({} as never, filterStore as never);
  (store as any).workspaceService = {
    // Never responds: it is the search still in flight.
    getViewIssues: (_slug: string, params: { filters: string }) => {
      filtrosPedidos.push(params.filters);
      return new Promise(() => {});
    },
  };
  return { store, filtrosPedidos, setFiltro: (filtro: string) => (filtroAtual = filtro) };
};

describe("WorkspaceIssues: filter that changes with the search in flight", () => {
  it("redoes the search with the new filter", () => {
    const { store, filtrosPedidos, setFiltro } = buildStore();
    void store.fetchIssues("quality", "all-issues", "init-loader", OPCOES);
    setFiltro('{"state_id__in":"a"}');
    void store.fetchIssuesWithExistingPagination("quality", "all-issues", "mutation");
    expect(filtrosPedidos).toEqual(["{}", '{"state_id__in":"a"}']);
  });
});
