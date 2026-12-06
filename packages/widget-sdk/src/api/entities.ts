import { sdkFetch } from "../http";
import type { PaginatedResponse, Entity, EntityFilters } from "../types";

/**
 * Entities: the clients served in the space.
 * @permission entities.read
 */
export const entitiesApi = {
  /**
   * Lists entities in name order. Inactive and frozen ones are left out, unless `include_inactive` is set.
   * @param filters Search, pagination and inclusion of inactive ones.
   * @returns A page of entities.
   * @example
   * const { data } = await entitiesApi.find({ search: "city hall" });
   */
  find(filters?: EntityFilters): Promise<PaginatedResponse<Entity>> {
    return sdkFetch("/entities", filters as any);
  },

  /**
   * Reads an entity by id.
   * @param id Entity id.
   * @returns The entity. Rejects with 404 if it does not exist in the space.
   * @example
   * const entidade = await entitiesApi.findById(id);
   */
  findById(id: string): Promise<Entity> {
    return sdkFetch(`/entities/${id}`);
  },
};
