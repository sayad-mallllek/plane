/**
 * Request returned to Quality (reopened or "Not served", 11/23/2026).
 * Pure rules; applied by `retorno-a-triagem.service.ts`.
 */
const URGENTE = "urgent";
const ALTA = "high";
const GRUPO_DA_TRIAGEM = "triage";

/** Returns with high priority; urgent stays urgent. */
export const readPrioridadeDoDevolvido = (prioridade: string | null): string =>
  prioridade === URGENTE ? URGENTE : ALTA;

/** Returned only while awaiting triage: once it leaves triage, Quality has handled it. */
export const isDevolvido = ({
  devolvidoEm,
  grupoDaEtapa,
}: {
  devolvidoEm: Date | null;
  grupoDaEtapa?: string | null;
}) => !!devolvidoEm && grupoDaEtapa === GRUPO_DA_TRIAGEM;
