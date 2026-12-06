/**
 * The request status, in the customer's language.
 *
 * The customer does not know triage, duplicates or state groups; they want to
 * know what happened to the request they opened. Refused and duplicate are not
 * ticket states: they are triage outcomes, and so come BEFORE looking at
 * the state (the refused ticket stays parked in some arbitrary state).
 */

/** `status` de `intake_issues`: -3 in service, -2 pending, 0 snoozed, 1 accepted, -1 refused, 2 duplicate, 3 served. */
export type EstadoDoChamado = { name: string; group: string; color: string; isTriage: boolean } | null;

export type Situacao = {
  /** What appears on the label. */
  rotulo: string;
  /** State group: it picks the color on screen. */
  grupo: string;
};

const EM_TRIAGEM: Situacao = { rotulo: "In triage", grupo: "triage" };

/** Triage outcomes that are not a ticket state. */
const DESFECHO_DA_TRIAGEM: Record<number, Situacao> = {
  [-3]: { rotulo: "In service", grupo: "triage" },
  [-1]: { rotulo: "Refused", grupo: "cancelled" },
  2: { rotulo: "Duplicate", grupo: "cancelled" },
};

/** Served without leaving triage: Service closed it without it becoming a ticket. */
const RESOLVIDA_NO_ATENDIMENTO: Situacao = { rotulo: "Resolved in service", grupo: "completed" };

const isResolvidaNoAtendimento = (intakeStatus: number, estado: EstadoDoChamado) =>
  intakeStatus === 3 && (!estado || estado.isTriage || estado.group === "triage");

export function situacaoDaSolicitacao(entrada: { intakeStatus: number; estado: EstadoDoChamado }): Situacao {
  const desfecho = DESFECHO_DA_TRIAGEM[entrada.intakeStatus];
  if (desfecho) return desfecho;
  if (isResolvidaNoAtendimento(entrada.intakeStatus, entrada.estado)) return RESOLVIDA_NO_ATENDIMENTO;
  const estado = entrada.estado;
  if (!estado || estado.isTriage || estado.group === "triage") return EM_TRIAGEM;
  return { rotulo: estado.name, grupo: estado.group };
}
