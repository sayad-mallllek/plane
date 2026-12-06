/** "urgent" priority = customer is blocked. Single rule for ticket highlighting. */
const PRIORIDADE_URGENTE = "urgent";

export const isPrioridadeUrgente = (prioridade: string | null | undefined): boolean =>
  prioridade === PRIORIDADE_URGENTE;
