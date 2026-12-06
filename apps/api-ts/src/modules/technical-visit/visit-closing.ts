/**
 * Closing lock for the visit. No database: it receives the visit with what the
 * PATCH will write and the already-resolved linked tickets.
 *
 * Applies when completing and when sending for signature: the printed report to be
 * signed is the same one that closes the visit when it comes back signed.
 */
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";

export type VisitaParaEncerrar = {
  startedAt: Date | null;
  finishedAt: Date | null;
  summary: string | null;
  conclusion: string | null;
  motUpdate: boolean;
  motBugFix: boolean;
  motTraining: boolean;
  motImprovement: boolean;
  motCommercial: boolean;
  motOther: boolean;
};

export type ChamadoVinculado = { codigo: string; isOpen: boolean };

/** Error that goes back to the form field (`path` is the field name in the API). */
export type VisitFieldError = { path: string; message: string };

const STATUS_QUE_ENCERRAM: ReadonlySet<number> = new Set([VISIT_STATUS.AGUARDANDO_ASSINATURA, VISIT_STATUS.CONCLUIDA]);

const GRUPOS_ENCERRADOS: ReadonlySet<string> = new Set(["completed", "cancelled"]);

const MOTIVOS = ["motUpdate", "motBugFix", "motTraining", "motImprovement", "motCommercial", "motOther"] as const;

export const requiresClosingCheck = (status: number): boolean => STATUS_QUE_ENCERRAM.has(status);

/** A ticket without a stage counts as open: nobody completed it. */
export const isChamadoAberto = (grupoDaEtapa: string | null | undefined): boolean =>
  !GRUPOS_ENCERRADOS.has(grupoDaEtapa ?? "");

/** The editor writes `<p></p>` for a field nobody filled in. */
export const isTextoVazio = (html: string | null | undefined): boolean =>
  (html ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim() === "";

const hasMotivo = (visita: VisitaParaEncerrar): boolean => MOTIVOS.some((motivo) => visita[motivo]);

const isFimAntesDoInicio = (visita: VisitaParaEncerrar): boolean =>
  !!visita.startedAt && !!visita.finishedAt && visita.finishedAt.getTime() < visita.startedAt.getTime();

type Regra = { path: string; message: string; isMissing: (visita: VisitaParaEncerrar) => boolean };

// The order is the form's: it is the order in which the screen shows the errors.
const REGRAS: readonly Regra[] = [
  { path: "started_at", message: "Enter the start date and time.", isMissing: (v) => !v.startedAt },
  { path: "finished_at", message: "Enter the end date and time.", isMissing: (v) => !v.finishedAt },
  { path: "finished_at", message: "The end must be after the start.", isMissing: isFimAntesDoInicio },
  { path: "summary", message: "Enter the visit summary.", isMissing: (v) => isTextoVazio(v.summary) },
  { path: "conclusion", message: "Enter the visit conclusion.", isMissing: (v) => isTextoVazio(v.conclusion) },
  { path: "motivos", message: "Select at least one reason for the visit.", isMissing: (v) => !hasMotivo(v) },
];

const findChamadosAbertos = (chamados: readonly ChamadoVinculado[]): VisitFieldError[] => {
  const abertos = chamados.filter((c) => c.isOpen).map((c) => c.codigo);
  if (!abertos.length) return [];
  return [{ path: "issues", message: `Complete the linked tickets before closing: ${abertos.join(", ")}.` }];
};

export function findClosingErrors(
  visita: VisitaParaEncerrar,
  chamados: readonly ChamadoVinculado[]
): VisitFieldError[] {
  const campos = REGRAS.filter((regra) => regra.isMissing(visita)).map(({ path, message }) => ({ path, message }));
  return [...campos, ...findChamadosAbertos(chamados)];
}
