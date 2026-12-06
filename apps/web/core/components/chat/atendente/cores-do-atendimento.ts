/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Only design system tokens: the default Tailwind palette (indigo, green,
// amber...) is turned off in `@plane/tailwind-config` (`--color-*: initial`) and
// generates no CSS. With `bg-indigo-600` the agent bubble was transparent
// with white text, and the status labels lost their background.
export const BOLHA_DA_MENSAGEM = {
  atendente: "rounded-br-md bg-accent-primary text-on-color",
  cliente: "rounded-bl-md border border-subtle bg-surface-1 text-primary",
} as const;

/** Double check mark of a message read by the customer. */
export const COR_DE_LIDA = "text-accent-primary";

/** Background of the initial in the avatar (the letter is `text-on-color`). */
export const CORES_DO_AVATAR = [
  "bg-label-indigo-bg-strong",
  "bg-label-emerald-bg-strong",
  "bg-label-crimson-bg-strong",
  "bg-accent-primary",
  "bg-label-grey-bg-strong",
] as const;

const ROTULO_DO_STATUS: Record<string, string> = {
  active: "Ativo",
  paused: "Em pausa",
  queued: "Na fila",
  bot: "Bot",
  closed: "Encerrado",
};

export const COR_DO_STATUS: Record<string, string> = {
  active: "bg-success-subtle text-success-primary",
  paused: "bg-warning-subtle text-warning-primary",
  queued: "bg-warning-subtle text-warning-primary",
  bot: "bg-accent-subtle text-accent-primary",
  closed: "bg-layer-2 text-tertiary",
};

const COR_DE_STATUS_DESCONHECIDO = "bg-layer-2 text-secondary";

/** Labels next to the customer name in the conversation header. */
export const ETIQUETA_DO_CABECALHO = {
  whatsapp: "bg-success-subtle text-success-primary",
  sistema: "bg-accent-subtle text-accent-primary",
  digitando: "text-success-primary",
} as const;

/** Conversation header buttons. */
export const TOM_DO_BOTAO = {
  principal: "border border-accent-strong bg-accent-primary text-on-color hover:bg-accent-primary-hover",
  neutro: "border border-subtle text-secondary hover:bg-layer-1",
  perigo: "border border-danger-strong text-danger-primary hover:bg-danger-subtle",
} as const;

export type TomDoBotao = keyof typeof TOM_DO_BOTAO;

/** "Waiting for agent" strip of the conversation in the queue. */
export const FAIXA_DA_FILA = {
  faixa: "border-warning-subtle bg-warning-subtle",
  texto: "text-warning-primary",
  dica: "text-warning-secondary",
  botao: "bg-warning-primary text-on-color hover:opacity-90",
} as const;

/** Filled star of the customer rating. */
export const COR_DA_ESTRELA = "fill-current text-warning-primary";

/** Icon of an answered call (a missed one uses `text-danger-primary`). */
export const COR_DE_LIGACAO_ATENDIDA = "text-success-primary";

/** Unread message counter and "New" badge in the list. */
export const COR_DO_CONTADOR = "bg-danger-primary text-on-color";

export const findClasseDaBolha = (sender: string): string =>
  sender === "attendant" ? BOLHA_DA_MENSAGEM.atendente : BOLHA_DA_MENSAGEM.cliente;

export const findRotuloDoStatus = (status: string): string => ROTULO_DO_STATUS[status] ?? status;

export const findCorDoStatus = (status: string): string => COR_DO_STATUS[status] ?? COR_DE_STATUS_DESCONHECIDO;

export const findCorDoAvatar = (texto: string): string => {
  const hash = [...texto].reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return CORES_DO_AVATAR[hash % CORES_DO_AVATAR.length];
};
