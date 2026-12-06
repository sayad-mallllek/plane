/**
 * One option on the requirements AI screen: name, what it does in plain
 * claro e o controle correspondente.
 *
 * An option that does not apply now stays **visible and dimmed**, with the reason written out.
 * Removing the control hides the feature's existence; leaving it clickable with
 * no effect makes the user believe they configured something. The middle ground is to show it,
 * dim it and say why.
 */
import type { ReactNode } from "react";
import { cn } from "@plane/utils";

type Props = {
  titulo: string;
  explicacao: ReactNode;
  /** When present, the row is dimmed and this is the reason shown. */
  motivoDesabilitado?: string;
  /** Wide controls (select, text field) go below the text. */
  controleAbaixo?: boolean;
  children: ReactNode;
};

export function LinhaDeOpcao(props: Props) {
  const { titulo, explicacao, motivoDesabilitado, controleAbaixo = false, children } = props;

  return (
    <div className="rounded-md border border-subtle p-3">
      <div className="flex items-center justify-between gap-4">
        <div className={cn("min-w-0", { "opacity-60": Boolean(motivoDesabilitado) })}>
          <p className="text-sm font-medium text-primary">{titulo}</p>
          <p className="text-13 text-secondary">{explicacao}</p>
        </div>
        {!controleAbaixo && <div className="shrink-0">{children}</div>}
      </div>

      {controleAbaixo && <div className="mt-3">{children}</div>}

      {motivoDesabilitado && <p className="mt-2 text-11 text-tertiary">{motivoDesabilitado}</p>}
    </div>
  );
}
