import { sdkFetch } from "../http";
import type { StatsOverview, EntityStats, PeriodFilters, PeriodStats } from "../types";

/**
 * Totals and statistics of the space.
 * @permission stats.read
 */
export const statsApi = {
  /**
   * Overview: open and closed tickets, requests and actions.
   * @param filters Query space.
   * @returns The totals of the space.
   * @example
   * const { worker_items_open } = await statsApi.overview();
   */
  overview(filters?: { workspace_slug?: string }): Promise<StatsOverview> {
    return sdkFetch("/stats/overview", filters as any);
  },

  /**
   * Ticket totals of an entity.
   * @param entityId Entity id.
   * @returns The totals of the entity.
   * @example
   * const { open } = await statsApi.byEntity(entidadeId);
   */
  byEntity(entityId: string): Promise<EntityStats> {
    return sdkFetch(`/stats/entity/${entityId}`);
  },

  /**
   * Tickets created and completed in a period. `start_date` and `end_date` are required.
   * @param params Period (YYYY-MM-DD) and, optionally, the space.
   * @returns The activity of the period.
   * @example
   * const mes = await statsApi.period({ start_date: "2026-10-01", end_date: "2026-10-31" });
   */
  period(params: PeriodFilters): Promise<PeriodStats> {
    return sdkFetch("/stats/period", params as any);
  },
};
