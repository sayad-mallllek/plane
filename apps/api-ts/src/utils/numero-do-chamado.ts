/**
 * Yearly ticket number ("12-2026"), as in the legacy service desk.
 *
 * Whoever GENERATES the number is the database: the trigger `issues_assign_ticket_number`
 * (migration 20260922120000_numero_anual_e_nao_lido) fills `ticket_sequence`
 * and `ticket_year` on every INSERT into `issues`, by any path. This module
 * only reads and writes the notation, and exposes the backfill.
 *
 * Rules:
 *  - the count is per WORKSPACE and restarts every year (the legacy was
 *    global, but the legacy had only one workspace);
 *  - the year is the opening year in Brasília time;
 *  - a migrated ticket with legacy number N-YYYY keeps that number, and the
 *    new count continues after it.
 */
import prisma from "@db";

/** Smallest and largest year accepted in the search: outside that it is some other number. */
const ANO_MINIMO = 1990;
const ANO_MAXIMO = 2099;

type ComNumero = { ticketSequence?: number | null; ticketYear?: number | null };

export type NumeroDoChamado = { sequencial: number; ano: number };

/** "12-2026", or null while the ticket has no number. */
export function formatNumeroDoChamado({ ticketSequence, ticketYear }: ComNumero): string | null {
  if (!ticketSequence || !ticketYear) return null;
  return `${ticketSequence}-${ticketYear}`;
}

type SolicitacaoCriada = ComNumero & {
  id: string;
  name: string;
  projectId: string;
  stateId: string | null;
  sequenceId: number;
};

/**
 * What opening a request returns (standalone and from the conversation): the yearly
 * number the service gives the customer, the system's (`label`) and the system NAME,
 * because the acronym generated on import ("RECUR1") does not say which one it is.
 */
export const buildNumerosDaSolicitacao = (issue: SolicitacaoCriada, projeto: { identifier: string; name: string }) => ({
  id: issue.id,
  name: issue.name,
  project_id: issue.projectId,
  state_id: issue.stateId,
  sequence_id: issue.sequenceId,
  ticket_number: formatNumeroDoChamado(issue),
  label: `${projeto.identifier}-${issue.sequenceId}`,
  project_name: projeto.name,
});

const isAnoPlausivel = (ano: number) => ano >= ANO_MINIMO && ano <= ANO_MAXIMO;

/** Notations with a separator: "12-2026", "12/2026", "12 2026", "12.2026". */
const COM_SEPARADOR = /^(\d{1,9})\s*[-/._\s]\s*(\d{4})$/;
/** Joined notation: "122026". The last four digits are the year. */
const COLADA = /^(\d{1,9})(\d{4})$/;

/**
 * Reads the ticket number the way the person types it, or null when the term
 * does not look like that. The decorative "#" is ignored.
 */
export function parseNumeroDoChamado(termo: string): NumeroDoChamado | null {
  const limpo = termo.trim().replace(/^#/, "");
  const casou = COM_SEPARADOR.exec(limpo) ?? COLADA.exec(limpo);
  if (!casou) return null;

  const numero = { sequencial: Number(casou[1]), ano: Number(casou[2]) };
  if (!numero.sequencial || !isAnoPlausivel(numero.ano)) return null;
  return numero;
}

/**
 * Numbers the tickets that are still without a number. Idempotent: the second call
 * returns 0. Runs in the migration and stays available for after an import
 * done with the trigger off (scripts/backfill-ticket-number.ts).
 */
export async function backfillNumerosDosChamados(): Promise<number> {
  const [linha] = await prisma.$queryRaw<{ numerados: number }[]>`SELECT backfill_issue_ticket_numbers() AS numerados`;
  return Number(linha?.numerados ?? 0);
}
