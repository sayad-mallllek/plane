/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Bulk messaging screen rules. Pure: no React, no network.

import type { FiltrosDoEnvio, ResumoDoEnvio } from "@/services/disparo.service";

/** Key of the action matrix that unlocks the screen and the button in the service view. */
export const ACAO_DO_DISPARO = "chat.disparo";

export const ABAS_DO_DISPARO = [
  { key: "mensagens", label: "Mensagens" },
  { key: "enviar", label: "Send" },
  { key: "historico", label: "History" },
  { key: "fila", label: "Z-API queue" },
  { key: "configuracao", label: "Settings" },
] as const;

export type AbaDoDisparo = (typeof ABAS_DO_DISPARO)[number]["key"];

const ROTULO_DO_ITEM: Record<string, string> = {
  pendente: "Queued",
  processando: "Sending",
  enviado: "Sent",
  falhou: "Failed",
  cancelado: "Canceled",
};

const ROTULO_DO_ENVIO: Record<string, string> = {
  em_andamento: "Sending",
  concluida: "Completed",
  cancelada: "Canceled",
};

export const statusDoItemLabel = (status: string): string => ROTULO_DO_ITEM[status] ?? status;

export const statusDoEnvioLabel = (status: string): string => ROTULO_DO_ENVIO[status] ?? status;

export const COR_DO_ITEM: Record<string, string> = {
  enviado: "text-success-primary",
  falhou: "text-danger-primary",
  cancelado: "text-tertiary",
};

export type EstadoDosFiltros = {
  entityType: number | null;
  entityId: string;
  projectId: string;
  /** Responsible-person types that receive it (Mayor, Accountant…); empty = all. */
  contactTypeIds: string[];
};

export const FILTROS_VAZIOS: EstadoDosFiltros = { entityType: null, entityId: "", projectId: "", contactTypeIds: [] };

export const buildFiltrosDoEnvio = (estado: EstadoDosFiltros): FiltrosDoEnvio => ({
  ...(estado.entityType !== null ? { entity_type: estado.entityType } : {}),
  ...(estado.entityId ? { entity_id: estado.entityId } : {}),
  ...(estado.projectId ? { project_id: estado.projectId } : {}),
  ...(estado.contactTypeIds.length ? { contact_type_ids: estado.contactTypeIds } : {}),
});

type DadosDoFormulario = { titulo: string; texto: string; arquivo: File | null; removerArquivo: boolean };

export function buildFormDaMensagem({ titulo, texto, arquivo, removerArquivo }: DadosDoFormulario): FormData {
  const form = new FormData();
  form.append("titulo", titulo);
  form.append("texto", texto);
  if (arquivo) form.append("arquivo", arquivo);
  if (!arquivo && removerArquivo) form.append("remover_arquivo", "true");
  return form;
}

type NomesDosFiltros = {
  tipos: Record<number, string>;
  entidades: Record<string, string>;
  sistemas: Record<string, string>;
  tiposDeContato?: Record<string, string>;
};

type FiltrosGravados = {
  entity_type?: number | null;
  entity_id?: string | null;
  project_id?: string | null;
  contact_type_ids?: string[] | null;
};

const describeTiposDeContato = (ids: string[] | null | undefined, nomes: Record<string, string> = {}) =>
  ids?.length ? ids.map((id) => nomes[id] ?? "Contact type").join(", ") : null;

export function describeFiltros(filtros: FiltrosGravados, nomes: NomesDosFiltros): string {
  const partes = [
    filtros.entity_type != null ? (nomes.tipos[filtros.entity_type] ?? `Type ${filtros.entity_type}`) : null,
    filtros.entity_id ? (nomes.entidades[filtros.entity_id] ?? "Entity") : null,
    filtros.project_id ? (nomes.sistemas[filtros.project_id] ?? "System") : null,
    describeTiposDeContato(filtros.contact_type_ids, nomes.tiposDeContato),
  ].filter((p): p is string => !!p);
  return partes.length ? partes.join(" · ") : "All responsible people";
}

/** Share of what was already attempted (sent, failed or canceled). */
export function getProgresso(resumo: ResumoDoEnvio): number {
  if (!resumo.total) return 100;
  return Math.round(((resumo.total - resumo.pendente - resumo.processando) / resumo.total) * 100);
}

export const isImagem = (mime: string | null | undefined): boolean => !!mime && mime.startsWith("image/");
