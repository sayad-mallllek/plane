/**
 * TV panel colors.
 *
 * The palette is the categorical one validated by the data visualization reference (dark
 * theme tones), checked for color blindness: no neighboring pair falls below the
 * separation floor, and all exceed 3:1 against the panel background. That is why the
 * values are LITERAL here, and not loose tones picked by taste.
 *
 * Color never carries meaning alone: every column has a label, every
 * map marker has a number and every status has text beside it.
 */

import type { FaixaDoVolume, UrgenciaDaEspera } from "./painel-helpers";

/** Panel background; the colors were validated against it. */
export const FUNDO_DO_PAINEL = "#101014";
export const FUNDO_DO_CARTAO = "#1a1a19";

/** Name of the column color (comes from the backend) → validated tone. */
export const COR_DA_COLUNA: Record<string, string> = {
  azul: "#3987e5",
  laranja: "#d95926",
  verde: "#199e70",
  ouro: "#c98500",
  rosa: "#d55181",
  roxo: "#9085e9",
  // Neutral on purpose: column without its own identity ("Pending").
  cinza: "#8b8b86",
};

export const corDaColuna = (cor: string): string => COR_DA_COLUNA[cor] ?? COR_DA_COLUNA.cinza!;

/** Status (never reused as a series color). */
export const STATUS = {
  bom: "#0ca30c",
  atencao: "#fab219",
  serio: "#ec835a",
  critico: "#d03b3b",
} as const;

/** Ticket priority; "urgent" is the service desk's "stalled client". */
export const COR_DA_PRIORIDADE: Record<string, string> = {
  urgent: STATUS.critico,
  high: STATUS.serio,
  medium: STATUS.atencao,
  low: "#3987e5",
  none: "#8b8b86",
};

export const ROTULO_DA_PRIORIDADE: Record<string, string> = {
  urgent: "Stalled client",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

/** Volume of open tickets on the map marker. */
export const COR_DA_FAIXA: Record<FaixaDoVolume, string> = {
  vazio: "#5b5b57",
  baixo: STATUS.bom,
  medio: STATUS.atencao,
  alto: STATUS.critico,
};

export const ROTULO_DA_FAIXA: Record<FaixaDoVolume, string> = {
  vazio: "No open tickets",
  baixo: "Up to 4 tickets",
  medio: "5 to 14 tickets",
  alto: "15 or more",
};

/** Wait in the service queue. */
export const COR_DA_URGENCIA: Record<UrgenciaDaEspera, string> = {
  normal: "#c3c2b7",
  atencao: STATUS.atencao,
  critico: STATUS.critico,
};

/** Severity of the backup delay (the backend sends the key). */
export const COR_DA_GRAVIDADE: Record<string, string> = {
  atencao: STATUS.atencao,
  alerta: STATUS.serio,
  critico: STATUS.critico,
};

/** Agent status on the side of the service panel. */
export const COR_DO_ATENDENTE: Record<string, string> = {
  online: STATUS.bom,
  invisivel: STATUS.atencao,
  offline: "#5b5b57",
};

export const ROTULO_DO_ATENDENTE: Record<string, string> = {
  online: "Online",
  invisivel: "Invisible",
  offline: "Offline",
};
