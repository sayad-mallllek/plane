/**
 * Who can change what in a visit, after the route has already required
 * `visit.manage` from the matrix. No database and no role number:
 *
 * - `visit.manage.all` (whoever manages): changes technician and date, cancels, deletes and
 *   edits any report, including of a closed visit.
 * - the visit's technician (`technicianId`): fills in the report of their own visit.
 *
 * In the service desk it was the same: only project management cancelled and changed technician or date,
 * and only the visit's technician edited the report.
 */
import { instanteDaEntrada } from "@utils/prazo";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";

export type VisitActor = { userId: string; canManageAll: boolean };

export type VisitaAtual = { technicianId: string | null; scheduledDate: Date | null; status: number };

export type VisitDenial = { status: 403 | 409; message: string };

const ENCERRADAS: ReadonlySet<number> = new Set([VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA]);

const CAMPOS_DE_AGENDA = ["technician_id", "scheduled_date"] as const;

export const isVisitaEncerrada = (status: number): boolean => ENCERRADAS.has(status);

export const isVisitOwner = (visita: VisitaAtual, userId: string): boolean => visita.technicianId === userId;

const readInstante = (valor: unknown): number | null => instanteDaEntrada(valor, "inicio")?.getTime() ?? null;

const isTrocaDeTecnico = (patch: Record<string, unknown>, visita: VisitaAtual): boolean =>
  "technician_id" in patch && (patch.technician_id || null) !== visita.technicianId;

const isTrocaDeData = (patch: Record<string, unknown>, visita: VisitaAtual): boolean =>
  "scheduled_date" in patch && readInstante(patch.scheduled_date) !== (visita.scheduledDate?.getTime() ?? null);

const isCancelamento = (patch: Record<string, unknown>, visita: VisitaAtual): boolean =>
  patch.status === VISIT_STATUS.CANCELADA && visita.status !== VISIT_STATUS.CANCELADA;

export const isSchedulingChange = (patch: Record<string, unknown>, visita: VisitaAtual): boolean =>
  isTrocaDeTecnico(patch, visita) || isTrocaDeData(patch, visita) || isCancelamento(patch, visita);

/** Any field besides the schedule and the cancellation is report. */
export const isReportChange = (patch: Record<string, unknown>): boolean =>
  Object.keys(patch).some(
    (campo) =>
      !(CAMPOS_DE_AGENDA as readonly string[]).includes(campo) &&
      !(campo === "status" && patch.status === VISIT_STATUS.CANCELADA)
  );

const ENCERRADA: VisitDenial = {
  status: 409,
  message: "Visit closed. Only those who manage visits can change it.",
};
const SO_GESTAO: VisitDenial = {
  status: 403,
  message: "Only those who manage visits can change the technician, the date or cancel the visit.",
};
const SO_O_TECNICO: VisitDenial = { status: 403, message: "Only the visit's technician fills in the report." };

type Guarda = {
  deny: VisitDenial;
  when: (patch: Record<string, unknown>, visita: VisitaAtual, actor: VisitActor) => boolean;
};

// The first guard that matches decides. Whoever manages passes all of them.
const GUARDAS: readonly Guarda[] = [
  { deny: ENCERRADA, when: (_p, visita, actor) => !actor.canManageAll && isVisitaEncerrada(visita.status) },
  { deny: SO_GESTAO, when: (patch, visita, actor) => !actor.canManageAll && isSchedulingChange(patch, visita) },
  {
    deny: SO_O_TECNICO,
    when: (patch, visita, actor) => !actor.canManageAll && !isVisitOwner(visita, actor.userId) && isReportChange(patch),
  },
];

export function findVisitDenial(
  patch: Record<string, unknown>,
  visita: VisitaAtual,
  actor: VisitActor
): VisitDenial | null {
  return GUARDAS.find((guarda) => guarda.when(patch, visita, actor))?.deny ?? null;
}

/** Linking a ticket and attaching a file are part of the report. */
export const findReportDenial = (visita: VisitaAtual, actor: VisitActor): VisitDenial | null =>
  findVisitDenial({ relatorio: true }, visita, actor);
