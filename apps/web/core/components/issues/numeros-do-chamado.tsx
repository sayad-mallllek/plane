/**
 * Badges with the ticket's annual number ("12-2026") and, when it is a different number,
 * the legacy service-desk number. Single source of both badges in list, board,
 * spreadsheet and detail: the rule for when to show the legacy one lives in
 * `getNumerosDoChamado` (@plane/utils).
 */
import type { TIssue } from "@plane/types";
import { cn, getNumerosDoChamado } from "@plane/utils";

type Props = {
  issue: Pick<TIssue, "ticket_number" | "legacy_ticket_number">;
  className?: string;
};

const SELO = "shrink-0 rounded px-1.5 py-0.5 font-mono text-10 font-semibold";

export function NumerosDoChamado({ issue, className }: Props) {
  const { numero, legado } = getNumerosDoChamado(issue);
  if (!numero && !legado) return null;

  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      {numero && (
        <span className={cn(SELO, "border border-subtle-1 bg-layer-1 text-secondary")} title="Ticket number">
          #{numero}
        </span>
      )}
      {legado && (
        <span
          className={cn(SELO, "bg-amber-100 text-amber-800 ring-amber-300 ring-1")}
          title="Number in the old system"
        >
          #{legado}
        </span>
      )}
    </span>
  );
}
