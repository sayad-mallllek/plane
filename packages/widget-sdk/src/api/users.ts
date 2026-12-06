import { sdkFetch } from "../http";
import type { PaginatedResponse, User, UserFilters } from "../types";

/**
 * The signed-in person and the members of the space.
 * @permission users.read
 */
export const usersApi = {
  /**
   * Reads the signed-in person. Does not depend on the space.
   * @returns The signed-in person.
   * @example
   * const eu = await usersApi.current();
   */
  current(): Promise<User> {
    return sdkFetch("/users/me");
  },

  /**
   * Lists the members of the space, in name order.
   * @param filters Search and pagination.
   * @returns A page of people.
   * @example
   * const { data } = await usersApi.find({ search: "ana" });
   */
  find(filters?: UserFilters): Promise<PaginatedResponse<User>> {
    return sdkFetch("/users", filters as any);
  },

  /**
   * Reads a member of the space by id.
   * @param id Person id.
   * @returns The person. Rejects with 404 if they are not part of the space.
   * @example
   * const pessoa = await usersApi.findById(id);
   */
  findById(id: string): Promise<User> {
    return sdkFetch(`/users/${id}`);
  },
};
