/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback } from "react";
import useSWR from "swr";
// services
import {
  auditService,
  type TAuditFilters,
  type TAuditLogPage,
  type TClientAuditAction,
} from "@/services/audit.service";

type UseAuditLogsOptions = {
  /** `true` queries only the user's own accesses (the data subject's right). */
  onlyMine?: boolean;
  enabled?: boolean;
};

/** Consulta paginada da trilha de auditoria (LGPD). */
export function useAuditLogs(
  workspaceSlug: string | undefined,
  filters: TAuditFilters = {},
  options: UseAuditLogsOptions = {}
) {
  const { onlyMine = false, enabled = true } = options;
  const key =
    workspaceSlug && enabled
      ? `AUDIT_LOGS_${onlyMine ? "MINE_" : ""}${workspaceSlug}_${JSON.stringify(filters)}`
      : null;

  const { data, error, isLoading, isValidating, mutate } = useSWR<TAuditLogPage>(
    key,
    key
      ? () => (onlyMine ? auditService.listMine(workspaceSlug!, filters) : auditService.list(workspaceSlug!, filters))
      : null,
    { revalidateOnFocus: false }
  );

  return {
    logs: data?.results ?? [],
    totalCount: data?.total_count ?? 0,
    hasNextPage: data?.next_page_results ?? false,
    nextCursor: data?.next_cursor,
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch: mutate,
  };
}

/** Print ceiling: the trail is for checking, the full export is the CSV. */
export const LIMITE_DA_IMPRESSAO_DA_AUDITORIA = 1000;

/** Fetches on demand the records for the current filters to print. */
export function useAuditLogsParaImpressao(workspaceSlug: string | undefined) {
  return useCallback(
    async (filters: TAuditFilters) => {
      if (!workspaceSlug) return [];
      const pagina = await auditService.list(workspaceSlug, {
        ...filters,
        cursor: `${LIMITE_DA_IMPRESSAO_DA_AUDITORIA}:0:0`,
      });
      return pagina?.results ?? [];
    },
    [workspaceSlug]
  );
}

/**
 * Records actions that only exist in the browser (print, export). A failure here
 * never interrupts what the user is doing.
 */
export function useAuditRecorder(workspaceSlug: string | undefined) {
  return useCallback(
    (action: TClientAuditAction, entity: string, entityId: string, metadata?: Record<string, unknown>) => {
      if (!workspaceSlug || !entityId) return;
      void auditService.record(workspaceSlug, { action, entity, entity_id: entityId, metadata });
    },
    [workspaceSlug]
  );
}
