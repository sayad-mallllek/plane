import { cn } from "@plane/utils";

type Props = { className?: string };

/** The label of the ticket returned to Quality: reopened or "Not served". */
export function EtiquetaDevolvido({ className }: Props) {
  return (
    <span
      className={cn(
        "shrink-0 rounded bg-danger-subtle px-1.5 py-0.5 text-10 font-semibold text-danger-primary",
        className
      )}
    >
      Returned
    </span>
  );
}
