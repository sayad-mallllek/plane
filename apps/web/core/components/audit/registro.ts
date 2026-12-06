/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// // "Record" column of the audit trail: the backend (`registro`) resolves the label and
// // the route. Only the safety net stays here for the old response
// // that does not yet carry the field, so the screen does not go back to showing a bare uuid.

import type { TAuditLog } from "@/services/audit.service";

/** What the administrator reads in the Record column. */
export function rotuloDoRegistro(log: TAuditLog, tituloDoTipo: string): string {
  return log.registro?.rotulo?.trim() || `${tituloDoTipo} ${log.entity_id.slice(0, 8)}`;
}

/** Route that opens the record, or null when there is nowhere to take the user. */
export function caminhoDoRegistro(log: TAuditLog): string | null {
  return log.registro?.caminho || null;
}
