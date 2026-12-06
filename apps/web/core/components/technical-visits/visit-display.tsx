/**
 * Visit display pieces used by the list, the detail and printing.
 */
import { cn } from "@plane/utils";
import { VISIT_STATUS } from "./visit-rules";

export const VISIT_STATUS_OPTIONS = [
  { value: VISIT_STATUS.AGENDADA, label: "Scheduled" },
  { value: VISIT_STATUS.EM_ANDAMENTO, label: "In Progress" },
  { value: VISIT_STATUS.RELATORIO, label: "Report" },
  { value: VISIT_STATUS.AGUARDANDO_ASSINATURA, label: "Awaiting Signature" },
  { value: VISIT_STATUS.CONCLUIDA, label: "Completed" },
  { value: VISIT_STATUS.CANCELADA, label: "Cancelled" },
] as const;

const STATUS_COLORS: Record<number, string> = {
  [VISIT_STATUS.AGENDADA]: "bg-blue-100 text-blue-800",
  [VISIT_STATUS.EM_ANDAMENTO]: "bg-yellow-100 text-yellow-800",
  [VISIT_STATUS.RELATORIO]: "bg-purple-100 text-purple-800",
  [VISIT_STATUS.AGUARDANDO_ASSINATURA]: "bg-orange-100 text-orange-800",
  [VISIT_STATUS.CONCLUIDA]: "bg-green-100 text-green-800",
  [VISIT_STATUS.CANCELADA]: "bg-red-100 text-red-800",
};

/** The 6 report reasons, in service desk order. */
export const VISIT_MOTIVOS = [
  { key: "mot_commercial", label: "Commercial" },
  { key: "mot_update", label: "Update" },
  { key: "mot_bug_fix", label: "Bug fix" },
  { key: "mot_training", label: "Follow-up or training" },
  { key: "mot_improvement", label: "Improvement request" },
  { key: "mot_other", label: "Other" },
] as const;

export type TVisitMotivoKey = (typeof VISIT_MOTIVOS)[number]["key"];

export function VisitStatusBadge({ status, label }: { status: number; label: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-11 font-medium",
        STATUS_COLORS[status] ?? "bg-surface-2 text-secondary"
      )}
    >
      {label}
    </span>
  );
}

export function VisitOverdueBadge() {
  return <span className="rounded-full bg-danger-primary px-2 py-0.5 text-11 font-medium text-white">Overdue</span>;
}

/** API message below the refused field. */
export function VisitFieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-11 text-danger-primary">{message}</p>;
}

export const INPUT_CLASS =
  "w-full rounded border border-subtle bg-surface-2 px-3 py-2 text-13 outline-none focus:border-accent-primary disabled:opacity-60";

export function toDateTimeLocal(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function fromDateTimeLocal(value: string) {
  return value ? new Date(value).toISOString() : null;
}

export const formatDateTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
