/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import type { TEntityContact, TEntityContactType } from "@plane/types";
// services
import entityContactService, {
  type TContactDuplicate,
  type TContactDuplicateQuery,
  type TEntityContactFilters,
  type TEntityContactPage,
} from "@/services/entity-contact.service";

export const ENTITY_CONTACTS_KEY = (workspaceSlug: string, filters: TEntityContactFilters) =>
  `ENTITY_CONTACTS_${workspaceSlug}_${JSON.stringify(filters)}`;

export const ENTITY_CONTACT_TYPES_KEY = (workspaceSlug: string) => `ENTITY_CONTACT_TYPES_${workspaceSlug}`;

/**
 * Contacts of a workspace, optionally filtered. The name/email/
 * phone search is done by the server (the legacy has 2433 records; filtering in the browser
 * would force downloading all of them).
 */
export const useEntityContacts = (workspaceSlug: string | undefined, filters: TEntityContactFilters = {}) => {
  const key = workspaceSlug ? ENTITY_CONTACTS_KEY(workspaceSlug, filters) : null;

  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refetch,
  } = useSWR<TEntityContact[]>(key, key ? () => entityContactService.list(workspaceSlug!, filters) : null, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });

  return {
    contacts: data ?? [],
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch,
  };
};

/**
 * One page of contacts. It is what the registration screen uses: with 2,433 records,
 * the whole list in the tree freezes the page on every click in a dropdown.
 *
 * `keepPreviousData` keeps the current page in place while the next one arrives —
 * without it the table flashes blank on every letter typed in the search.
 */
export const useEntityContactsPage = (
  workspaceSlug: string | undefined,
  filters: TEntityContactFilters = {},
  perPage = 50,
  cursor?: string
) => {
  const key = workspaceSlug
    ? `${ENTITY_CONTACTS_KEY(workspaceSlug, filters)}_${perPage}_${cursor ?? "primeira"}`
    : null;

  const { data, error, isLoading, isValidating, mutate } = useSWR<TEntityContactPage>(
    key,
    key ? () => entityContactService.listPage(workspaceSlug!, filters, perPage, cursor) : null,
    { revalidateOnFocus: false, keepPreviousData: true }
  );

  return {
    contacts: data?.results ?? [],
    total: data?.total ?? 0,
    nextCursor: data?.nextCursor ?? null,
    prevCursor: data?.prevCursor ?? null,
    hasNext: data?.hasNext ?? false,
    hasPrev: data?.hasPrev ?? false,
    error,
    isLoading,
    isFetching: isValidating,
    refetch: mutate,
  };
};

/** Contacts of an entity — contract shortcut, own cache. */
export const useEntityContactsOf = (workspaceSlug: string | undefined, entityId: string | null | undefined) => {
  const key = workspaceSlug && entityId ? `ENTITY_CONTACTS_OF_${workspaceSlug}_${entityId}` : null;

  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refetch,
  } = useSWR<TEntityContact[]>(key, key ? () => entityContactService.listByEntity(workspaceSlug!, entityId!) : null, {
    revalidateOnFocus: false,
  });

  return {
    contacts: data ?? [],
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch,
  };
};

/** Roles (Mayor, Secretary, IT Technician) — short, stable list. */
export const useEntityContactTypes = (workspaceSlug: string | undefined) => {
  const key = workspaceSlug ? ENTITY_CONTACT_TYPES_KEY(workspaceSlug) : null;

  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refetch,
  } = useSWR<TEntityContactType[]>(key, key ? () => entityContactService.listTypes(workspaceSlug!) : null, {
    revalidateOnFocus: false,
  });

  return {
    types: data ?? [],
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch,
  };
};

/**
 * Contacts with the same phone or email. It is only a warning: whoever registers decides whether
 * it is the same person. Without a phone or email, it is not queried.
 */
export const useContactDuplicates = (workspaceSlug: string | undefined, query: TContactDuplicateQuery) => {
  const hasCriteria = Boolean(query.phone || query.email);
  const key = workspaceSlug && hasCriteria ? `CONTACT_DUPLICATES_${workspaceSlug}_${JSON.stringify(query)}` : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<TContactDuplicate[]>(
    key,
    key ? () => entityContactService.findDuplicates(workspaceSlug!, query) : null,
    { revalidateOnFocus: false, keepPreviousData: true }
  );
  return {
    duplicates: hasCriteria ? (data ?? []) : [],
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch: mutate,
  };
};
