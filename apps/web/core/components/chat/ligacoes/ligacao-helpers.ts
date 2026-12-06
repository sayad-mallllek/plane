/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Screen rules for FreePBX calls. Pure: nothing here calls the API.
 */

export const PHONE_CHANNEL = "phone";

export const isLigacao = (s: { channel: string }): boolean => s.channel === PHONE_CHANNEL;

/** Options of the type filter in the service list (`?channel=` of the chat-backend). */
export const CANAL_FILTROS = [
  { value: "", label: "All" },
  { value: "whatsapp,native", label: "Conversations" },
  { value: PHONE_CHANNEL, label: "Calls" },
] as const;

const STATUS_LABEL: Record<string, string> = { answered: "Answered", missed: "Missed" };

export const statusDaLigacaoLabel = (status: string): string => STATUS_LABEL[status] ?? status;

const doisDigitos = (n: number) => String(n).padStart(2, "0");

export function formatDuracao(segundos: number | null | undefined): string {
  if (segundos == null) return "";
  const horas = Math.floor(segundos / 3600);
  const minutos = Math.floor((segundos % 3600) / 60);
  const resto = segundos % 60;
  if (horas) return `${horas}h ${doisDigitos(minutos)}min`;
  if (minutos) return resto ? `${minutos}min ${doisDigitos(resto)}s` : `${minutos}min`;
  return `${resto}s`;
}

type ErroDoServidor = { detail?: string; errors?: { path: string; message: string }[] } | undefined;

/** `errors: [{ path, message }]` from the chat-backend becomes a message per form field. */
export const groupErrosPorCampo = (erro: ErroDoServidor): Record<string, string> =>
  Object.fromEntries((erro?.errors ?? []).map((e) => [e.path, e.message]));

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escapeHtml = (texto: string) => texto.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

type DadosDoChamado = {
  protocol: string;
  clientName: string | null | undefined;
  clientPhone: string | null | undefined;
  descricao: string | null | undefined;
  entityId: string | null | undefined;
  chatUrl: string;
};

/**
 * The ticket opened from the call already comes filled in: who called, what they
 * asked for (escaped, because it is typed text) and the customer's entity.
 */
export function buildChamadoDaLigacao(d: DadosDoChamado) {
  const quem = d.clientName || d.clientPhone || "Customer";
  const descricao = d.descricao ? `<p>${escapeHtml(d.descricao)}</p>` : "";
  return {
    name: `Call ${d.protocol}: ${quem}`,
    description_html:
      `<p><strong>Phone service</strong>, ${escapeHtml(quem)} (protocol ${escapeHtml(d.protocol)}).</p>` +
      descricao +
      `<p><a href="${escapeHtml(d.chatUrl)}">View call record</a></p>`,
    ...(d.entityId ? { entity_id: d.entityId } : {}),
  };
}
