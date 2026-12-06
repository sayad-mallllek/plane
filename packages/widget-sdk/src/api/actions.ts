import { sdkFetch } from "../http";
import type { PaginatedResponse, Action, ActionFilters, ActionStats } from "../types";

/**
 * Tickets in the summarized actions view (without assignees or labels).
 * @permission actions.read
 */
export const actionsApi = {
  /**
   * Lists actions, from last changed to oldest.
   * @param filters Filters and pagination. Without `workspace_slug`, the open space applies.
   * @returns A page of actions.
   * @example
   * const { data } = await actionsApi.find({ assignee_id: pessoaId, limit: 5 });
   */
  find(filters?: ActionFilters): Promise<PaginatedResponse<Action>> {
    return sdkFetch("/actions", filters as any);
  },

  /**
   * Reads an action by id.
   * @param id Ticket id.
   * @returns The action. Rejects with 404 if it does not exist or the person cannot see it.
   * @example
   * const acao = await actionsApi.findById(id);
   */
  findById(id: string): Promise<Action> {
    return sdkFetch(`/actions/${id}`);
  },

  /**
   * Totals of open and closed actions.
   * @param filters Query space.
   * @returns The totals.
   * @example
   * const { open, closed } = await actionsApi.stats();
   */
  stats(filters?: Pick<ActionFilters, "workspace_slug">): Promise<ActionStats> {
    return sdkFetch("/actions/stats", filters as any);
  },
};
