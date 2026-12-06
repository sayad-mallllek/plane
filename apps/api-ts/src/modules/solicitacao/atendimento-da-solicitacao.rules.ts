/**
 * Who says whether the customer was served, after Quality has completed the ticket
 * (new intranet tests 3, 11/19/2026): Served closes the request; Not
 * served, with a reason, sends the ticket back to triage. Pure rules, no
 * database; applied by `nao-atendido.service.ts` and the triage PATCH.
 */
import {
  buildComentarioComMotivo,
  MINIMO_DO_MOTIVO,
  readMotivoEscrito,
  type MotivoEscrito,
} from "@modules/solicitacao/motivo-escrito.rules";
import { EProjectAction, roleCan, type EffectiveRole } from "@utils/permissions";

export const STATUS_ACEITA = 1;
export const STATUS_PENDENTE = -2;

/** Whoever opened it, whoever opens requests (all of Service) or whoever triages. */
export const isQuemConfirmaAtendimento = ({ isQuemAbriu, role }: { isQuemAbriu: boolean; role: EffectiveRole }) =>
  isQuemAbriu || roleCan(role, EProjectAction.INTAKE_CREATE) || roleCan(role, EProjectAction.INTAKE_REVIEW);

export const MENSAGEM_SEM_PERMISSAO = "Your role does not allow saying whether the request was served.";
export const MENSAGEM_NAO_CONCLUIDO = "The ticket must be Completed before saying whether it was served.";

/** Only an accepted request whose ticket was completed awaits confirmation. */
export const isAguardandoConfirmacao = ({ status, grupoDaEtapa }: { status: number; grupoDaEtapa: string | null }) =>
  status === STATUS_ACEITA && grupoDaEtapa === "completed";

export const MENSAGEM_SEM_MOTIVO = `Write what was missing in at least ${MINIMO_DO_MOTIVO} characters.`;

/** The Not served reason (rich or plain text); too short is returned on the field it came in. */
export const readMotivoDoNaoAtendido = (corpo: { motivo?: unknown; motivo_html?: unknown }): MotivoEscrito =>
  readMotivoEscrito(corpo, MENSAGEM_SEM_MOTIVO);

/** The comment left on the ticket: Quality reads what was missing when triage reopens. */
export const buildComentarioDoNaoAtendido = (motivo: MotivoEscrito): MotivoEscrito =>
  buildComentarioComMotivo("Not served: returned to triage.", motivo);
