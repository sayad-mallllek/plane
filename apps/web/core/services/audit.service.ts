/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Audit trail (LGPD): querying the records and sending the events that only
// happen in the browser (print, screen export).

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

/**
 * Record cited by the trail row, already resolved by the backend: the label is
 * what the person reads and `caminho` is the route that opens the record (null when the
 * type has no screen or the record was removed).
 */
export type TRegistroDaAuditoria = {
  tipo: string;
  id: string;
  rotulo: string;
  caminho: string | null;
};

export type TAuditLog = {
  registro: TRegistroDaAuditoria | null;
  id: string;
  workspace_id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_ip: string | null;
  entity: string;
  entity_id: string;
  action: string;
  changes: Record<string, unknown>;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type TAuditLogPage = {
  results: TAuditLog[];
  total_count: number;
  next_cursor: string;
  prev_cursor: string;
  next_page_results: boolean;
  prev_page_results: boolean;
};

export type TAuditFilters = {
  entity?: string;
  entity_id?: string;
  actor_id?: string;
  /** One or more actions separated by commas. */
  action?: string;
  date_from?: string;
  date_to?: string;
  cursor?: string;
};

/** Actions the browser can record on its own. */
export type TClientAuditAction = "print" | "export" | "download" | "view";

function toQuery(filters: TAuditFilters = {}): string {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export class AuditService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  /** Full audit trail of the workspace (administrators only). */
  async list(workspaceSlug: string, filters: TAuditFilters = {}): Promise<TAuditLogPage> {
    return this.get(`/api/workspaces/${workspaceSlug}/audit-logs/${toQuery(filters)}`)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  /** The user's own accesses — the data subject's right of access (LGPD). */
  async listMine(workspaceSlug: string, filters: TAuditFilters = {}): Promise<TAuditLogPage> {
    return this.get(`/api/workspaces/${workspaceSlug}/audit-logs/me/${toQuery(filters)}`)
      .then((res) => res?.data)
      .catch((err) => {
        throw err?.response?.data;
      });
  }

  /** CSV URL — used for a direct link/download, preserving the screen filters. */
  exportUrl(workspaceSlug: string, filters: TAuditFilters = {}): string {
    return `${API_BASE_URL}/api/workspaces/${workspaceSlug}/audit-logs/export/${toQuery(filters)}`;
  }

  /**
   * Records an event that only exists on the client. Must never break the user's
   * action: a network failure here cannot prevent printing.
   */
  async record(
    workspaceSlug: string,
    payload: { action: TClientAuditAction; entity: string; entity_id: string; metadata?: Record<string, unknown> }
  ): Promise<void> {
    return this.post(`/api/workspaces/${workspaceSlug}/audit-logs/`, payload)
      .then(() => undefined)
      .catch(() => undefined);
  }
}

export const auditService = new AuditService();
