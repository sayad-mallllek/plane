/**
 * Who accepts, declines or marks as a duplicate a triage request.
 *
 * The answer comes from the action matrix (`intake.review`, or `intake.review_urgent`
 * on an urgent request), the same one the server checks on the request PATCH: the
 * screen does not decide by role level.
 */

import { isPrioridadeUrgente } from "@/helpers/prioridade.helper";

/** Pending (-2) and snoozed (0) still await triage. */
export const STATUS_QUE_AGUARDAM_TRIAGEM = [-2, 0] as const;

export const ACAO_DE_TRIAGEM = "intake.review";

/** Accept or decline the urgent request, even without triaging the others (the urgent strip leads to it). */
export const ACAO_DE_TRIAGEM_DO_URGENTE = "intake.review_urgent";

type Pergunta = { can: (acao: string) => boolean; status: number | undefined; priority?: string | null };

const isAguardandoTriagem = (status: number | undefined) =>
  status !== undefined && (STATUS_QUE_AGUARDAM_TRIAGEM as readonly number[]).includes(status);

const canDecidir = ({ can, priority }: Pergunta) =>
  can(ACAO_DE_TRIAGEM) || (isPrioridadeUrgente(priority) && can(ACAO_DE_TRIAGEM_DO_URGENTE));

export const isTriagemPermitida = (pergunta: Pergunta): boolean =>
  isAguardandoTriagem(pergunta.status) && canDecidir(pergunta);
