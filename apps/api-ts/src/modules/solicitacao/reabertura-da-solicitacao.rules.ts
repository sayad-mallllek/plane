/**
 * Reopen the refused request (11/23/2026): the customer did not accept the refusal
 * and Service sends the request back to triage, with the reason. Pure rules;
 * applied by `retorno-a-triagem.service.ts`. Whoever says whether the
 * request was served can reopen it (`isQuemConfirmaAtendimento`): whoever opened it, all of
 * Service or whoever triages.
 */
import {
  buildComentarioComMotivo,
  MINIMO_DO_MOTIVO,
  readMotivoEscrito,
  type MotivoEscrito,
} from "@modules/solicitacao/motivo-escrito.rules";

const STATUS_RECUSADA = -1;

export const MENSAGEM_SEM_PERMISSAO = "Your role does not allow reopening the request.";
export const MENSAGEM_NAO_RECUSADA = "Only a refused request can be reopened.";
export const MENSAGEM_SEM_MOTIVO = `Write why to reopen in at least ${MINIMO_DO_MOTIVO} characters.`;

export const isRecusada = (status: number): boolean => status === STATUS_RECUSADA;

/** The reopening reason (rich or plain text); too short is returned on the field it came in. */
export const readMotivoDaReabertura = (corpo: { motivo?: unknown; motivo_html?: unknown }): MotivoEscrito =>
  readMotivoEscrito(corpo, MENSAGEM_SEM_MOTIVO);

/** The comment left on the ticket: Quality reads why the request came back. */
export const buildComentarioDaReabertura = (motivo: MotivoEscrito): MotivoEscrito =>
  buildComentarioComMotivo("Request reopened: returned to triage.", motivo);
