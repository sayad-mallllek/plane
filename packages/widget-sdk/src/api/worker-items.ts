import { sdkFetch } from "../http";
import type { PaginatedResponse, WorkerItem, WorkerItemFilters, WorkerItemStats } from "../types";

/**
 * Tickets of the space, only from the systems the person can see.
 * @permission worker-items.read
 */
export const workerItemsApi = {
  /**
   * Lists tickets, from most recent to oldest (by last change).
   * @param filters Filters and pagination. Without `workspace_slug`, the open space applies.
   * @returns A page of tickets.
   * @example
   * const pagina = await workerItemsApi.find({ status: "started", limit: 10 });
   * console.log(pagina.total, pagina.data[0]?.name);
   */
  find(filters?: WorkerItemFilters): Promise<PaginatedResponse<WorkerItem>> {
    return sdkFetch("/worker-items", filters as any);
  },

  /**
   * Reads a ticket by id.
   * @param id Ticket id.
   * @returns The ticket. Rejects with 404 if it does not exist or the person cannot see it.
   * @example
   * const chamado = await workerItemsApi.findById("0190f7c2-...");
   */
  findById(id: string): Promise<WorkerItem> {
    return sdkFetch(`/worker-items/${id}`);
  },

  /**
   * Ticket totals: open, closed and by priority.
   * @param filters Space and, optionally, an entity.
   * @returns The totals.
   * @example
   * const { open, by_priority } = await workerItemsApi.stats({ entity_id: entidadeId });
   */
  stats(filters?: Pick<WorkerItemFilters, "workspace_slug" | "entity_id">): Promise<WorkerItemStats> {
    return sdkFetch("/worker-items/stats", filters as any);
  },
};
