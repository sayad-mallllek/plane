/**
 * Technical visit status, as stored in `technical_visits.status`.
 * Single source: route, report and service desk importer read from here.
 */
export const VISIT_STATUS = {
  AGENDADA: 0,
  EM_ANDAMENTO: 1,
  RELATORIO: 2,
  AGUARDANDO_ASSINATURA: 3,
  CONCLUIDA: 4,
  CANCELADA: 5,
} as const;

export type VisitStatus = (typeof VISIT_STATUS)[keyof typeof VISIT_STATUS];

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  [VISIT_STATUS.AGENDADA]: "Scheduled",
  [VISIT_STATUS.EM_ANDAMENTO]: "In Progress",
  [VISIT_STATUS.RELATORIO]: "Report in Progress",
  [VISIT_STATUS.AGUARDANDO_ASSINATURA]: "Awaiting Signature",
  [VISIT_STATUS.CONCLUIDA]: "Completed",
  [VISIT_STATUS.CANCELADA]: "Cancelled",
};

export const getVisitStatusLabel = (status: number): string =>
  VISIT_STATUS_LABELS[status as VisitStatus] ?? "Unknown";
