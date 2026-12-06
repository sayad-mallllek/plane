/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// helpers
import { API_BASE_URL } from "@plane/constants";
// plane web constants
import type { AI_EDITOR_TASKS } from "@/constants/ai";
// services
import { APIService } from "@/services/api.service";
// types
// FIXME:
// import { IGptResponse } from "@plane/types";
// helpers

export type TTaskPayload = {
  casual_score?: number;
  formal_score?: number;
  task: AI_EDITOR_TASKS;
  text_input: string;
};

/** What the screen knows about the ticket and sends along so the AI can get oriented. */
export type TContextoDaMelhoria = {
  issue_title?: string;
  project_name?: string;
  status?: string;
  priority?: string;
  assignees?: string[];
  previous_comments?: string[];
};

/** Where the button is: gives the server the bank context and the permission. */
export type TAlvoDaMelhoria = {
  campo?: "descricao" | "comentario";
  project_id?: string;
  issue_id?: string;
};

/**
 * The server guard's suspicions — Part 3 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`. They **inform, not veto**: the proposal
 * arrives whole and the author decides. "The AI may have lost 4.2.1" is what
 * allows deciding; a generic warning would not.
 */
export type TAvisosDeMelhoria = {
  /** Excerpts of the original that may not have survived the rewrite. */
  perdidos: string[];
  /** Data that only appears in the proposal. */
  inventados: string[];
};

/** The checklist score before and after. A reference for choosing, not a verdict. */
export type TAceitacaoDaMelhoria = {
  antes: number;
  depois: number;
};

export type TMelhoriaDeTexto = {
  /** The HTML that came out of the editor, as the server received it. */
  original: string;
  /** The AI proposal. Empty when the model produced nothing. */
  proposta: string;
  /**
   * Why there was no proposal, in the server's words — it is the one that knows whether the
   * AI stayed silent or returned the same text. `null` when there was a proposal.
   */
  motivo: string | null;
  /** `null` when the provider cannot say — and then the screen reserves no space. */
  avisos: TAvisosDeMelhoria | null;
  aceitacao: TAceitacaoDaMelhoria | null;
};

const comoObjeto = (valor: unknown): Record<string, unknown> =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};

const comoTexto = (valor: unknown): string => (typeof valor === "string" ? valor : "");

const comoListaDeTextos = (valor: unknown): string[] =>
  Array.isArray(valor)
    ? valor.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];

/**
 * `Number(null)` and `Number("")` are zero: without checking the type first, "no
 * score came" would become "score zero" — and zero is an accusation, not an absence.
 */
const comoNota = (valor: unknown): number | null => {
  if (typeof valor !== "number" && typeof valor !== "string") return null;
  const bruto = Number(valor);
  if (!Number.isFinite(bruto)) return null;
  return Math.min(Math.max(Math.round(bruto), 0), 100);
};

/** Without any suspicion the list does not exist: no empty block on screen. */
const lerAvisos = (corpo: Record<string, unknown>): TAvisosDeMelhoria | null => {
  const bruto = comoObjeto(corpo.avisos);
  const perdidos = comoListaDeTextos(bruto.perdidos);
  const inventados = comoListaDeTextos(bruto.inventados);
  if (perdidos.length === 0 && inventados.length === 0) return null;
  return { perdidos, inventados };
};

/** One score without the other is not a comparison — and a comparison is what gets shown. */
const lerAceitacao = (corpo: Record<string, unknown>): TAceitacaoDaMelhoria | null => {
  const bruto = comoObjeto(corpo.aceitacao);
  const antes = comoNota(bruto.antes);
  const depois = comoNota(bruto.depois);
  if (antes === null || depois === null) return null;
  return { antes, depois };
};

/**
 * `mudou: false` is the honest case of the model producing nothing, and it takes
 * precedence over whatever comes with it: an empty proposal is what the screen needs to know to tell
 * the truth instead of announcing an update that did not happen.
 */
const lerProposta = (corpo: Record<string, unknown>): string => {
  if (corpo.mudou === false) return "";
  return comoTexto(corpo.response) || comoTexto(corpo.texto);
};

const normalizarMelhoria = (dados: unknown, enviado: string): TMelhoriaDeTexto => {
  const corpo = comoObjeto(dados);
  return {
    original: comoTexto(corpo.original) || enviado,
    proposta: lerProposta(corpo),
    motivo: comoTexto(corpo.detail).trim() || null,
    avisos: lerAvisos(corpo),
    aceitacao: lerAceitacao(corpo),
  };
};

/** The AI produced no proposal at all. */
export const semProposta = (melhoria: TMelhoriaDeTexto): boolean => melhoria.proposta.trim().length === 0;

/** It produced one, and it is the same text — the defect that originated the side-by-side comparison. */
export const propostaIdentica = (melhoria: TMelhoriaDeTexto): boolean =>
  melhoria.proposta.trim() === melhoria.original.trim();

export class AIService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async createGptTask(workspaceSlug: string, data: { prompt: string; task: string }): Promise<any> {
    return this.post(`/api/workspaces/${workspaceSlug}/ai-assistant/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async performEditorTask(
    workspaceSlug: string,
    data: TTaskPayload
  ): Promise<{
    response: string;
  }> {
    return this.post(`/api/workspaces/${workspaceSlug}/rephrase-grammar/`, data)
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  /**
   * Asks for the AI proposal for the text in the editor.
   *
   * **Replaces nothing**: returns the original and the proposal side by side, with the
   * guard's suspicions and the before/after score when the provider can say.
   * The author decides, in the comparison — the route only proposes.
   */
  async improveText(
    workspaceSlug: string,
    content: string,
    context?: TContextoDaMelhoria,
    // With the ids the server builds the bank context (including attachments) and
    // checks the project permission; without them, only what the screen knows is left.
    alvo?: TAlvoDaMelhoria
  ): Promise<TMelhoriaDeTexto> {
    return this.post(`/api/workspaces/${workspaceSlug}/ai-assistant/improve-text/`, {
      content,
      context,
      ...alvo,
    })
      .then((res) => normalizarMelhoria(res?.data, content))
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
