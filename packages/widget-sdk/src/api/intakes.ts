import { sdkFetch } from "../http";
import type { PaginatedResponse, Intake, IntakeFilters, IntakeStats } from "../types";

/**
 * Triage requests, only from the systems the person can see.
 * @permission intakes.read
 */
export const intakesApi = {
  /**
   * Lists requests, from newest to oldest.
   * @param filters Filters and pagination. Without `workspace_slug`, the open space applies.
   * @returns A page of requests.
   * @example
   * const { data } = await intakesApi.find({ project_id: sistemaId });
   */
  find(filters?: IntakeFilters): Promise<PaginatedResponse<Intake>> {
    return sdkFetch("/intakes", filters as any);
  },

  /**
   * Reads a request by id.
   * @param id Request id.
   * @returns The request. Rejects with 404 if it does not exist or the person cannot see it.
   * @example
   * const solicitacao = await intakesApi.findById(id);
   */
  findById(id: string): Promise<Intake> {
    return sdkFetch(`/intakes/${id}`);
  },

  /**
   * Total of visible requests.
   * @param filters Query space.
   * @returns The total.
   * @example
   * const { total } = await intakesApi.stats();
   */
  stats(filters?: Pick<IntakeFilters, "workspace_slug">): Promise<IntakeStats> {
    return sdkFetch("/intakes/stats", filters as any);
  },
};
