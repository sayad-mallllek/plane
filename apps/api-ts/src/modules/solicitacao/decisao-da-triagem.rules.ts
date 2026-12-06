/**
 * Who decides the request (accept, refuse, snooze, duplicate), no database:
 * whoever triages (`intake.review`) always; an urgent request also accepts
 * `intake.review_urgent`, the action the urgent strip uses.
 */
import { EProjectAction } from "@utils/permissions";

const PRIORIDADE_URGENTE = "urgent";

const ACOES_DE_QUEM_TRIA: EProjectAction[] = [EProjectAction.INTAKE_REVIEW];

const ACOES_DO_URGENTE: EProjectAction[] = [...ACOES_DE_QUEM_TRIA, EProjectAction.INTAKE_REVIEW_URGENT];

/** One of the returned actions is enough to decide a request with this priority. */
export const readAcoesQueDecidemATriagem = (prioridade: string | null | undefined): EProjectAction[] =>
  prioridade === PRIORIDADE_URGENTE ? ACOES_DO_URGENTE : ACOES_DE_QUEM_TRIA;
