/**
 * Contacts registry as seen by the technical visit screens: the entity active contacts,
 * the available types and the quick registration of whoever received the
 * team and was not yet in the system.
 */
import { useCallback } from "react";

import { endpoints, EntityContact, EntityContactDraft, EntityContactType } from "@/api";
import { normalizeContactDraft } from "@/utils/visit-contacts";
import { useAsync } from "./useAsync";

/**
 * Active types, in the order defined on the server. The default is the "system
 * user" type: it describes whoever operates the system on site, the common case of
 * whoever receives the technician at the entity.
 */
export function useEntityContactTypes(slug?: string) {
  const request = useAsync<EntityContactType[]>(
    () => (slug ? endpoints.entityContacts.types(slug) : Promise.resolve([])),
    [slug],
  );
  const types = request.data ?? [];
  const preferred = types.find((t) => t.is_system_user) ?? types[0];
  return { types, defaultTypeId: preferred?.id ?? null, loading: request.loading };
}

export function useEntityContacts(slug?: string, entityId?: string | null) {
  const { types, defaultTypeId } = useEntityContactTypes(slug);

  const request = useAsync<EntityContact[]>(
    () =>
      slug
        ? endpoints.entityContacts.list(slug, { entity_id: entityId ?? undefined, is_active: true })
        : Promise.resolve([]),
    [slug, entityId],
  );
  const { refetch } = request;

  const create = useCallback(
    async (draft: EntityContactDraft): Promise<EntityContact> => {
      if (!slug) throw new Error("No workspace selected.");
      const created = await endpoints.entityContacts.create(slug, {
        ...normalizeContactDraft(draft),
        entity_id: draft.entity_id ?? entityId ?? null,
      });
      refetch();
      return created;
    },
    [slug, entityId, refetch],
  );

  return {
    contacts: request.data ?? [],
    types,
    defaultTypeId,
    loading: request.loading,
    error: request.error,
    refetch,
    create,
  };
}
