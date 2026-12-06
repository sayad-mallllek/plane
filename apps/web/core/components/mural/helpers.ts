/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TMuralAnexo, TMuralRecadoPayload } from "@/services/mural.service";

/** Matrix action that allows publishing, editing, deactivating and seeing who has read. */
export const MURAL_PUBLISH = "mural.publish";

export type TMuralFiltros = {
  desde?: string;
  ate?: string;
  inactive?: boolean;
  cursor?: string;
  perPage?: number;
};

const PARAMETROS: Record<keyof TMuralFiltros, string> = {
  desde: "desde",
  ate: "ate",
  inactive: "inactive",
  cursor: "cursor",
  perPage: "per_page",
};

/** History filters in the query string; empty and `false` are left out. */
export function buildMuralQuery(filtros: TMuralFiltros): string {
  const params = new URLSearchParams();
  (Object.keys(PARAMETROS) as (keyof TMuralFiltros)[])
    .filter((chave) => !!filtros[chave])
    .forEach((chave) => params.set(PARAMETROS[chave], String(filtros[chave])));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export type TRecadoForm = {
  title: string;
  description_html: string;
  is_pinned: boolean;
  is_required: boolean;
  /** `YYYY-MM-DD` from the `<input type="date">`; the API reads it as end of day. */
  expires_at: string;
  attachment_id: string;
  attachment_name: string;
};

export const MURAL_FORM_VAZIO: TRecadoForm = {
  title: "",
  description_html: "<p></p>",
  is_pinned: false,
  is_required: false,
  expires_at: "",
  attachment_id: "",
  attachment_name: "",
};

type TRecadoEditavel = {
  title: string;
  description_html: string;
  is_pinned: boolean;
  is_required: boolean;
  expires_at: string | null;
  attachment: TMuralAnexo | null;
};

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** Date of the instant in the time zone of whoever is on the screen, in the date field format. */
const toCampoDeData = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
};

export function toRecadoForm(recado: TRecadoEditavel | null | undefined): TRecadoForm {
  if (!recado) return MURAL_FORM_VAZIO;
  return {
    title: recado.title,
    description_html: recado.description_html,
    is_pinned: recado.is_pinned,
    is_required: recado.is_required,
    expires_at: toCampoDeData(recado.expires_at),
    attachment_id: recado.attachment?.id ?? "",
    attachment_name: recado.attachment?.name ?? "",
  };
}

/**
 * HTML the editor mounts with. It comes from the SAME state that becomes the payload: what the
 * screen shows is what goes to the API. The editor does not mount with empty content,
 * so the new message starts in a blank paragraph.
 */
export const editorInicial = (form: TRecadoForm): string => form.description_html || "<p></p>";

export function buildRecadoPayload(form: TRecadoForm): TMuralRecadoPayload {
  return {
    title: form.title.trim(),
    description_html: form.description_html,
    is_pinned: form.is_pinned,
    is_required: form.is_required,
    expires_at: form.expires_at || null,
    attachment_id: form.attachment_id || null,
  };
}

/** The API `errors: [{path, message}]` becomes a field → message map, to mark the field. */
export function getFieldErrors(erro: unknown): Record<string, string> {
  const lista = (erro as { errors?: unknown } | null | undefined)?.errors;
  if (!Array.isArray(lista)) return {};
  return Object.fromEntries(
    lista
      .filter((e): e is { path: string; message: string } => typeof e?.path === "string")
      .map((e) => [e.path, e.message])
  );
}

/** Mandatory message to show now: the first pending one not yet confirmed in this session. */
export function getAvisoAtual<T extends { id: string }>(pendentes: T[] | undefined, confirmados: Set<string>) {
  return pendentes?.find((r) => !confirmados.has(r.id));
}

export const isMuralEvent = (event: { entity: string }) => event.entity === "mural";

/** Messages the person has not read yet. With none, the home card becomes a single line. */
export const countRecadosNovos = (recados: { is_read: boolean }[] | undefined) =>
  recados?.filter((r) => !r.is_read).length ?? 0;
