/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Ombudsman, internal anonymous report, résumés and the managers' email list.
// Contract in apps/api-ts/src/modules/{ouvidoria,denuncia,curriculo,contato-email}
// and `.claude/ouvidoria-denuncia-curriculos.md`.

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

export type TPessoaResumo = { id: string; display_name: string };

export type TPagina<T> = {
  results: T[];
  total_count: number;
  next_cursor: string;
  prev_cursor: string;
  next_page_results: boolean;
  prev_page_results: boolean;
};

import type { TSolicitacaoDaOuvidoria } from "@/components/ouvidoria/solicitacao-da-ouvidoria";

export type TOuvidoria = {
  id: string;
  created_at: string;
  kind: "sugestao" | "reclamacao";
  kind_label: string;
  entity: { id: string; name: string } | null;
  cnpj: string | null;
  name: string;
  phone: string | null;
  message: string;
  protocol: string | null;
  chat_session_id: string | null;
  is_read: boolean;
  read_at: string | null;
  read_by: TPessoaResumo | null;
  /** The request created from this record, with the process. */
  solicitacao: TSolicitacaoDaOuvidoria | null;
};

export type TNovaSolicitacaoDaOuvidoria = { project_id: string; atendente_id: string; titulo?: string };

export type TAtendente = { id: string; display_name: string };

export type TDenuncia = {
  id: string;
  title: string;
  description: string;
  is_anonymous: boolean;
  /** Day only (`YYYY-MM-DD`): the report deliberately stores no time. */
  reported_on: string;
  author: TPessoaResumo | null;
};

export type TDenunciaPayload = { title: string; description: string; is_anonymous: boolean };

export type TCurriculo = {
  id: string;
  received_at: string;
  name: string;
  phone: string | null;
  email: string | null;
  position: string;
  city: string | null;
  /** "chat" (WhatsApp bot) or "site" (Work with us page). */
  source: string;
  message: string | null;
  file_name: string;
  file_size: number;
  is_read: boolean;
  read_at: string | null;
  read_by: TPessoaResumo | null;
  is_interviewed: boolean;
  interviewed_at: string | null;
  interviewed_by: TPessoaResumo | null;
};

/** Retention period (LGPD) and the switch for the public application page. */
export type TCurriculoConfig = { retention_days: number; site_enabled: boolean };

export type TCurriculoMarcacao = Partial<{ is_read: boolean; is_interviewed: boolean }>;

export type TEmailDaLista = {
  email: string;
  name: string;
  entity_name: string | null;
  origem: "responsavel" | "interno";
};

export type TListaDeEmails = { total: number; emails: string[]; items: TEmailDaLista[] };

const rethrow = (err: { response?: { data?: unknown } }) => {
  throw err?.response?.data;
};

const dataOf = <T>(res: { data?: T } | undefined) => res?.data as T;

export class OuvidoriaService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private ws(slug: string) {
    return `/api/workspaces/${slug}`;
  }

  // ── Ouvidoria ──
  listOuvidoria(slug: string, query: string): Promise<TPagina<TOuvidoria>> {
    return this.get(`${this.ws(slug)}/ouvidoria/${query}`)
      .then(dataOf<TPagina<TOuvidoria>>)
      .catch(rethrow);
  }

  countOuvidoriaNaoLidas(slug: string): Promise<{ count: number }> {
    return this.get(`${this.ws(slug)}/ouvidoria/unread-count/`)
      .then(dataOf<{ count: number }>)
      .catch(rethrow);
  }

  markOuvidoriaLida(slug: string, id: string): Promise<TOuvidoria> {
    return this.post(`${this.ws(slug)}/ouvidoria/${id}/read/`, {})
      .then(dataOf<TOuvidoria>)
      .catch(rethrow);
  }

  createSolicitacaoDaOuvidoria(slug: string, id: string, data: TNovaSolicitacaoDaOuvidoria) {
    return this.post(`${this.ws(slug)}/ouvidoria/${id}/solicitacao/`, data)
      .then(dataOf<{ issue_id: string; ouvidoria: TOuvidoria }>)
      .catch(rethrow);
  }

  /** Who can receive a request (Support). */
  listAtendentes(slug: string): Promise<TAtendente[]> {
    return this.get(`${this.ws(slug)}/atendentes/`)
      .then(dataOf<TAtendente[]>)
      .catch(rethrow);
  }

  // ── Anonymous report ──
  createDenuncia(slug: string, data: TDenunciaPayload) {
    return this.post(`${this.ws(slug)}/denuncias/`, data)
      .then(dataOf)
      .catch(rethrow);
  }

  listDenuncias(slug: string, query: string): Promise<TPagina<TDenuncia>> {
    return this.get(`${this.ws(slug)}/denuncias/${query}`)
      .then(dataOf<TPagina<TDenuncia>>)
      .catch(rethrow);
  }

  // ── Résumés ──
  listCurriculos(slug: string, query: string): Promise<TPagina<TCurriculo>> {
    return this.get(`${this.ws(slug)}/curriculos/${query}`)
      .then(dataOf<TPagina<TCurriculo>>)
      .catch(rethrow);
  }

  listVagas(slug: string): Promise<string[]> {
    return this.get(`${this.ws(slug)}/curriculos/positions/`)
      .then(dataOf<string[]>)
      .catch(rethrow);
  }

  markCurriculo(slug: string, id: string, data: TCurriculoMarcacao): Promise<TCurriculo> {
    return this.patch(`${this.ws(slug)}/curriculos/${id}/`, data)
      .then(dataOf<TCurriculo>)
      .catch(rethrow);
  }

  removeCurriculo(slug: string, id: string): Promise<void> {
    return this.delete(`${this.ws(slug)}/curriculos/${id}/`)
      .then(() => undefined)
      .catch(rethrow);
  }

  readConfigDeCurriculos(slug: string): Promise<TCurriculoConfig> {
    return this.get(`${this.ws(slug)}/curriculos/config/`)
      .then(dataOf<TCurriculoConfig>)
      .catch(rethrow);
  }

  /** Saves only what comes in the payload: retention period and switch are different buttons. */
  saveConfigDeCurriculos(slug: string, data: Partial<TCurriculoConfig>): Promise<TCurriculoConfig> {
    return this.patch(`${this.ws(slug)}/curriculos/config/`, data)
      .then(dataOf<TCurriculoConfig>)
      .catch(rethrow);
  }

  /** Direct link: the browser downloads with the session cookie, and the API audits. */
  getCurriculoDownloadUrl(slug: string, id: string) {
    return `${API_BASE_URL}${this.ws(slug)}/curriculos/${id}/download/`;
  }

  // ── Managers' email list ──
  findListaDeEmails(slug: string, query: string): Promise<TListaDeEmails> {
    return this.get(`${this.ws(slug)}/contact-emails/${query}`)
      .then(dataOf<TListaDeEmails>)
      .catch(rethrow);
  }

  getListaDeEmailsCsvUrl(slug: string, query: string) {
    return `${API_BASE_URL}${this.ws(slug)}/contact-emails/export/${query}`;
  }
}

const ouvidoriaService = new OuvidoriaService();

export default ouvidoriaService;
