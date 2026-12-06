/**
 * The status of a request as the global Requests show it.
 *
 * Besides the stored statuses (-2 pending, -1 refused, 0 postponed, 1 accepted,
 * 2 duplicate, 3 served), there is the "concluido" status: the request whose
 * ticket has already finished. It is the row label (`readSituacao`).
 *
 * The tabs (23/11/2026): completing the ticket leaves the request ACCEPTED, waiting
 * for support to say whether the client was served (see
 * `@utils/atendimento-da-solicitacao`). While waiting, it stays in "Pending",
 * with the Completed label; Served moves it to "Completed" (only 3) and Not
 * served sends it back to triage. "Accepted" (`status=1`) leaves out those of a
 * completed ticket. "All" does not filter.
 *
 * The `GET /:slug/global-intake-issues/` filter receives `status` with values
 * separated by commas: status numbers, `concluido` and/or `todos`.
 */

import type { Prisma } from "@prisma/client";

export const SITUACAO_CONCLUIDA = "concluido";
export const SITUACAO_TODAS = "todos";

const PENDENTE = -2;
const ACEITA = 1;
const ATENDIDA = 3;
const GRUPO_CONCLUIDO = "completed";

const CHAMADO_CONCLUIDO = { issue: { state: { group: GRUPO_CONCLUIDO } } } satisfies Prisma.IntakeIssueWhereInput;

/** Accepted request of a completed ticket: waits for support to say whether the client was served. */
const ESPERA_O_ATENDIMENTO = { status: ACEITA, ...CHAMADO_CONCLUIDO } satisfies Prisma.IntakeIssueWhereInput;

/** Filters that are not "the status is this number". */
const FILTRO_ESPECIAL: Record<string, Prisma.IntakeIssueWhereInput> = {
  [SITUACAO_CONCLUIDA]: { status: ATENDIDA },
  [String(PENDENTE)]: { OR: [{ status: PENDENTE }, ESPERA_O_ATENDIMENTO] },
  [String(ACEITA)]: { status: ACEITA, NOT: CHAMADO_CONCLUIDO },
};

const isStatusNumerico = (valor: string) => /^-?\d+$/.test(valor);

const buildFiltro = (valor: string): Prisma.IntakeIssueWhereInput | null =>
  FILTRO_ESPECIAL[valor] ?? (isStatusNumerico(valor) ? { status: Number(valor) } : null);

/** Prisma `where` for the `status` filter values (any of them will do). */
export function buildFiltroDaSituacao(valores: string[]): Prisma.IntakeIssueWhereInput {
  // All does not filter; Prisma reads `OR: [{}]` as "none".
  if (valores.some((valor) => valor.trim() === SITUACAO_TODAS)) return {};
  return {
    OR: valores
      .map((valor) => buildFiltro(valor.trim()))
      .filter((filtro): filtro is Prisma.IntakeIssueWhereInput => filtro !== null),
  };
}

const isConcluida = (status: number, grupoDaEtapa: string | null) =>
  status === ATENDIDA || (status === ACEITA && grupoDaEtapa === GRUPO_CONCLUIDO);

/** The status of a request: `concluido` or the status itself, as text. */
export function readSituacao(status: number, grupoDaEtapa: string | null): string {
  return isConcluida(status, grupoDaEtapa) ? SITUACAO_CONCLUIDA : String(status);
}

/**
 * Resolved request that the opener has not seen yet: the number on the
 * Request/Triage menu. Resolved means served or waiting for support
 * (the ticket finished), without the opener having seen it (`vistoPeloSolicitanteEm`, set when opening the resolved request and
 * reset when it reopens, see @utils/atendimento-da-solicitacao).
 */
export const FILTRO_RESOLVIDA_NAO_VISTA: Prisma.IntakeIssueWhereInput = {
  AND: [{ OR: [{ status: ATENDIDA }, ESPERA_O_ATENDIMENTO] }, { vistoPeloSolicitanteEm: null }],
};

type SolicitacaoParaOVisto = {
  status: number;
  grupoDaEtapa: string | null;
  vistoPeloSolicitanteEm: Date | null;
};

/** The same rule as the filter, for an already loaded request. */
export const isResolvidaNaoVista = ({ status, grupoDaEtapa, vistoPeloSolicitanteEm }: SolicitacaoParaOVisto) =>
  isConcluida(status, grupoDaEtapa) && !vistoPeloSolicitanteEm;

/** Already resolved: only then does the opener having seen it make sense. */
export const isResolvida = (status: number, grupoDaEtapa: string | null) => isConcluida(status, grupoDaEtapa);
