/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Contacts: the flesh-and-blood people inside an entity (mayor,
// secretary, IT technician, system user). In the interface the record is
// called "Contacts"; in the technical visit the block is called "Contact persons", which is
// whoever received the technician. Contract in `.claude/CONTRATO_RESPONSAVEIS.md`.

import { API_BASE_URL } from "@plane/constants";
import type { TEntityContact, TEntityContactType } from "@plane/types";
import { APIService } from "@/services/api.service";

export type { TEntityContact, TEntityContactType };

export type TEntityContactFilters = {
  entity_id?: string;
  type_id?: string;
  /** Matches name, email and phone (digits only). */
  search?: string;
  is_active?: boolean;
  has_phone?: boolean;
  /** System (project) the contact looks after. */
  project_id?: string;
};

/** One page of the listing. `cursor` is opaque: it came from the server and goes back to it. */
export type TEntityContactPage = {
  results: TEntityContact[];
  total: number;
  nextCursor: string | null;
  prevCursor: string | null;
  hasNext: boolean;
  hasPrev: boolean;
};

/** Fields the server accepts on POST/PATCH — `phone_digits` is derived there. */
export type TEntityContactPayload = Partial<
  Pick<
    TEntityContact,
    | "entity_id"
    | "type_id"
    | "user_id"
    | "name"
    | "email"
    | "phone"
    | "photo"
    | "birth_date"
    | "is_active"
    | "receive_messages"
    | "notes"
    | "project_ids"
  >
>;

function toQuery(filters: Record<string, unknown> = {}): string {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/**
 * The listing returns a plain array without `per_page`/`cursor` and a paginated envelope with
 * them — same shape as the entities module. The screen always asks for the whole list,
 * so we accept both and normalize here.
 */
function toList(data: unknown): TEntityContact[] {
  if (Array.isArray(data)) return data as TEntityContact[];
  const results = (data as { results?: TEntityContact[] } | null)?.results;
  return Array.isArray(results) ? results : [];
}

/** Contact with the same phone or email as the one being registered. */
export type TContactDuplicate = {
  id: string;
  name: string;
  entity_name: string | null;
  matches: ("phone" | "email")[];
};

export type TContactDuplicateQuery = { phone?: string; email?: string; exclude_id?: string };

export class EntityContactService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async list(workspaceSlug: string, filters: TEntityContactFilters = {}): Promise<TEntityContact[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/entity-contacts/${toQuery(filters)}`)
      .then((res) => toList(res?.data))
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  /**
   * One page at a time. The base has 2,433 contacts coming from the service desk: asking for everything
   * brings the screen down — not because of the network, but because of the 2,433 rows in the tree, which
   * make every dropdown opening recompute the whole table.
   */
  async listPage(
    workspaceSlug: string,
    filters: TEntityContactFilters = {},
    perPage = 50,
    cursor?: string
  ): Promise<TEntityContactPage> {
    const query = toQuery({ ...filters, per_page: perPage, cursor });
    return this.get(`/api/workspaces/${workspaceSlug}/entity-contacts/${query}`)
      .then((res) => {
        const d = res?.data ?? {};
        return {
          results: toList(d),
          total: d.total_count ?? d.count ?? toList(d).length,
          nextCursor: d.next_cursor ?? null,
          prevCursor: d.prev_cursor ?? null,
          hasNext: !!d.next_page_results,
          hasPrev: !!d.prev_page_results,
        };
      })
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  /** Contract shortcut; same shape as the listing. */
  async findDuplicates(workspaceSlug: string, query: TContactDuplicateQuery): Promise<TContactDuplicate[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/entity-contacts/duplicates/${toQuery(query)}`)
      .then((res) => res?.data ?? [])
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async listByEntity(workspaceSlug: string, entityId: string): Promise<TEntityContact[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/entities/${entityId}/contacts/`)
      .then((res) => toList(res?.data))
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async retrieve(workspaceSlug: string, contactId: string): Promise<TEntityContact> {
    return this.get(`/api/workspaces/${workspaceSlug}/entity-contacts/${contactId}/`)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async create(workspaceSlug: string, data: TEntityContactPayload): Promise<TEntityContact> {
    return this.post(`/api/workspaces/${workspaceSlug}/entity-contacts/`, data)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async update(workspaceSlug: string, contactId: string, data: TEntityContactPayload): Promise<TEntityContact> {
    return this.patch(`/api/workspaces/${workspaceSlug}/entity-contacts/${contactId}/`, data)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  /** Soft delete on the server (`deletedAt`). */
  async destroy(workspaceSlug: string, contactId: string): Promise<void> {
    return this.delete(`/api/workspaces/${workspaceSlug}/entity-contacts/${contactId}/`)
      .then(() => undefined)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async listTypes(workspaceSlug: string): Promise<TEntityContactType[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/entity-contact-types/`)
      .then((res) => {
        const data = res?.data;
        if (Array.isArray(data)) return data as TEntityContactType[];
        return (data?.results ?? []) as TEntityContactType[];
      })
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async createType(workspaceSlug: string, data: Partial<TEntityContactType>): Promise<TEntityContactType> {
    return this.post(`/api/workspaces/${workspaceSlug}/entity-contact-types/`, data)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async updateType(
    workspaceSlug: string,
    typeId: string,
    data: Partial<TEntityContactType>
  ): Promise<TEntityContactType> {
    return this.patch(`/api/workspaces/${workspaceSlug}/entity-contact-types/${typeId}/`, data)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  async destroyType(workspaceSlug: string, typeId: string): Promise<void> {
    return this.delete(`/api/workspaces/${workspaceSlug}/entity-contact-types/${typeId}/`)
      .then(() => undefined)
      .catch((err) => {
        throw err?.response?.data;
      });
  }
}

const entityContactService = new EntityContactService();
export default entityContactService;
