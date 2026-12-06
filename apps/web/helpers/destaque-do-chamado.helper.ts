import { isPrioridadeUrgente } from "@/helpers/prioridade.helper";

/**
 * The ticket outline on the board, list and triage: the "blocked customer"
 * (urgent) and the one returned to Quality (reopened or "Not served") while
 * it waits for triage (23/11/2026). The backend decides when it is returned.
 */
type ChamadoComDestaque = { priority?: string | null; is_devolvido?: boolean };

export const isChamadoEmDestaque = ({ priority, is_devolvido }: ChamadoComDestaque): boolean =>
  isPrioridadeUrgente(priority) || !!is_devolvido;
