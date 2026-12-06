/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure rules for the ombudsman, anonymous report, résumé and email list
// screens, and for the "action" step in the bot flow editor. Contract in
// apps/api-ts/src/modules/{ouvidoria,denuncia,curriculo,contato-email} e
// `.claude/ouvidoria-denuncia-curriculos.md`.

/** Matrix actions (`ACTION_CATALOG` of api-ts). All Manager and admin by default. */
export const ACOES = {
  OUVIDORIA_READ: "ouvidoria.read",
  OUVIDORIA_CRIAR_SOLICITACAO: "ouvidoria.criar_solicitacao",
  DENUNCIA_READ: "denuncia.read",
  CURRICULO_READ: "curriculo.read",
  CONTATO_EXPORT: "contato.export",
} as const;

const toQuery = (pares: Array<[string, string | undefined]>): string => {
  const params = new URLSearchParams();
  pares.filter(([, valor]) => !!valor?.trim()).forEach(([chave, valor]) => params.set(chave, valor!.trim()));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
};

export type TOuvidoriaFiltros = { kind: string; read: string; cursor: string | undefined };

export const buildOuvidoriaQuery = (f: TOuvidoriaFiltros) =>
  toQuery([
    ["kind", f.kind],
    ["read", f.read],
    ["cursor", f.cursor],
  ]);

export type TCurriculoFiltros = { position: string; read: string; interviewed: string; cursor: string | undefined };

export const buildCurriculoQuery = (f: TCurriculoFiltros) =>
  toQuery([
    ["position", f.position],
    ["read", f.read],
    ["interviewed", f.interviewed],
    ["cursor", f.cursor],
  ]);

export type TContatoEmailFiltros = {
  entityId: string;
  entityType: string;
  projectIds: string[];
  isWithMembers: boolean;
};

export const buildContatoEmailQuery = (f: TContatoEmailFiltros) =>
  toQuery([
    ["entity_id", f.entityId],
    ["entity_type", f.entityType],
    ["project_ids", f.projectIds.join(",")],
    ["include_members", f.isWithMembers ? "true" : ""],
  ]);

/** Page 0 has no cursor; the others use the `limit:page:0` format of the API. */
export const buildPaginaCursor = (porPagina: number, pagina: number) =>
  pagina ? `${porPagina}:${pagina}:0` : undefined;

/** Public address of the résumé submission page, to publish and to copy. */
export const buildLinkDeInscricao = (origem: string, slug: string) =>
  `${origem.replace(/\/+$/, "")}/trabalhe-conosco?workspace=${encodeURIComponent(slug)}`;

/** Origin stored on the résumé → word the screen shows. */
const ROTULO_DA_ORIGEM: Record<string, string> = { site: "Site", chat: "WhatsApp" };

export const rotuloDaOrigem = (source: string | null | undefined) => ROTULO_DA_ORIGEM[source ?? ""] ?? "WhatsApp";

/** Date and time in the time zone of whoever is on the screen. */
export const formatDataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" }) : "";

/** `YYYY-MM-DD` (day without time) as `dd/mm/yyyy`, without going through Date and without a time zone. */
export const formatDia = (dia: string) => dia.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

/** Separator accepted in the BCC field of Outlook and Gmail. */
export const formatEmailsParaCopiar = (emails: string[]) => emails.join("; ");

export const isOuvidoriaEvent = (event: { entity: string }) => event.entity === "ouvidoria";

// ── "Action" step of the bot flow ────────────────────────────────────────────

export type TPassoDeAcao = {
  type: string;
  destino?: string;
  params?: Record<string, string>;
  prompts?: Record<string, string>;
};

export type TMudancaDoPasso =
  | { destino: string }
  | { param: [chave: string, valor: string] }
  | { prompt: [campo: string, texto: string] };

const withoutVazios = (mapa: Record<string, string>) =>
  Object.fromEntries(Object.entries(mapa).filter(([, valor]) => valor.trim()));

/** Applies a change from the screen to the step. Changing the destination clears what belonged to the previous one. */
export function updatePassoDeAcao(passo: TPassoDeAcao, mudanca: TMudancaDoPasso): TPassoDeAcao {
  if ("destino" in mudanca) return { type: "action", destino: mudanca.destino, params: {}, prompts: {} };
  if ("param" in mudanca) return { ...passo, params: { ...passo.params, [mudanca.param[0]]: mudanca.param[1] } };
  return { ...passo, prompts: withoutVazios({ ...passo.prompts, [mudanca.prompt[0]]: mudanca.prompt[1] }) };
}
