/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Reply to whoever opened a request, when their ticket is concluded.
// Applies to ANY origin — portal, service or opened internally: in all of them
// someone on the other side is waiting for a reply. The backend knows which
// tickets were born from a request and which are still without a reply — see
// apps/api-ts/src/modules/portal/resposta.ts.

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

/** A concluded ticket, born from a request, still without a reply. */
export type TRespostaPendente = {
  issue_id: string;
  project_id: string;
  codigo: string;
  titulo: string;
  sistema: string;
  estado: string;
  /** Name of whoever is waiting: the portal account or whoever opened the request. */
  cliente: string;
  /** "portal" changes what the window promises — see `resposta-ao-cliente-modal`. */
  origem: string;
  concluido_em: string | null;
};

export class PortalRespostaService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  /** What this user needs to reply. */
  async pendentes(workspaceSlug: string): Promise<TRespostaPendente[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/portal-answers/pending/`)
      .then((res) => res?.data?.results ?? [])
      .catch(() => []);
  }

  /**
   * Sends the reply, written in the rich editor: the portal shows it in the customer's account,
   * the others notify whoever opened it. The server sanitizes the HTML through the allow list.
   */
  async responder(workspaceSlug: string, issueId: string, respostaHtml: string): Promise<void> {
    return this.post(`/api/workspaces/${workspaceSlug}/portal-answers/${issueId}/`, { resposta_html: respostaHtml })
      .then(() => undefined)
      .catch((err) => {
        throw err?.response?.data ?? err;
      });
  }

  /** Concludes without replying — an explicit decision, recorded with author and time. */
  async pular(workspaceSlug: string, issueId: string, motivo?: string): Promise<void> {
    return this.post(`/api/workspaces/${workspaceSlug}/portal-answers/${issueId}/`, { pular: true, motivo })
      .then(() => undefined)
      .catch((err) => {
        throw err?.response?.data ?? err;
      });
  }
}

export const portalRespostaService = new PortalRespostaService();
