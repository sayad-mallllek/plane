/**
 * Triage decision rules, no database: what counts as deciding (only whoever has
 * `intake.review`), the mandatory refusal reason and the comment that carries the
 * reason to whoever opened the request.
 */
import {
  buildComentarioComMotivo,
  MINIMO_DO_MOTIVO,
  readMotivoEscrito,
  type MotivoEscrito,
} from "@modules/solicitacao/motivo-escrito.rules";

export const STATUS_RECUSADA = -1;

/** Aceitar (1), recusar (-1), adiar (0) e marcar duplicada (2) decidem o destino do pedido. */
const STATUS_DE_DECISAO = new Set([-1, 0, 1, 2]);

export const MENSAGEM_SEM_MOTIVO = `Write the refusal reason in at least ${MINIMO_DO_MOTIVO} characters.`;

type CorpoDaTriagem = {
  status?: unknown;
  duplicate_to?: unknown;
  snoozed_till?: unknown;
  motivo?: unknown;
  motivo_html?: unknown;
};

/** Does the body decide the request? Snoozing and marking as duplicate also arrive through their own fields. */
export const isDecisaoDaTriagem = (corpo: CorpoDaTriagem): boolean =>
  STATUS_DE_DECISAO.has(Number(corpo.status)) || corpo.duplicate_to !== undefined || corpo.snoozed_till !== undefined;

export const isRecusa = (corpo: CorpoDaTriagem): boolean => Number(corpo.status) === STATUS_RECUSADA;

/** The refusal reason (rich or plain text); too short is returned on the field it came in. */
export const readMotivoDaRecusa = (corpo: CorpoDaTriagem): MotivoEscrito =>
  readMotivoEscrito(corpo, MENSAGEM_SEM_MOTIVO);

/** The comment left on the ticket: whoever opened it reads the reason on the request itself. */
export const buildComentarioDaRecusa = (motivo: MotivoEscrito): MotivoEscrito =>
  buildComentarioComMotivo("Request refused.", motivo);
