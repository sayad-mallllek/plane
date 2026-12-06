/**
 * The server guard's suspicions about the AI proposal.
 *
 * They sit **next to the apply button**, not at the top of the window, because that is where
 * the decision happens: "the AI may have dropped 4.2.1" only helps whoever has their
 * finger on the button. The suspect passage appears in full — a generic warning ("check
 * the text") helps nobody decide.
 *
 * They inform and nothing more: the proposal arrives whole, the guard does not veto, and the
 * author can apply even with a warning on screen. No suspicion at all — an
 * external provider that cannot say, or nothing suspicious — and the block does not exist.
 */
import { TriangleAlert } from "lucide-react";
// plane imports
import { cn } from "@plane/utils";
// services
import type { TAvisosDeMelhoria } from "@/services/ai.service";

type TAvisosDaMelhoriaProps = {
  avisos: TAvisosDeMelhoria | null;
  className?: string;
};

type TLinha = {
  chave: keyof TAvisosDeMelhoria;
  rotulo: string;
};

const LINHAS: TLinha[] = [
  { chave: "perdidos", rotulo: "The AI may have dropped:" },
  { chave: "inventados", rotulo: "The AI may have invented:" },
];

export const AvisosDaMelhoria = (props: TAvisosDaMelhoriaProps) => {
  const { avisos, className } = props;

  if (!avisos) return null;

  const linhas = LINHAS.filter((linha) => avisos[linha.chave].length > 0);
  if (linhas.length === 0) return null;

  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md border border-warning-primary/40 bg-warning-subtle p-2.5",
        className
      )}
    >
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-primary" />
      <div className="min-w-0 space-y-1">
        {linhas.map((linha) => (
          <p key={linha.chave} className="flex flex-wrap items-center gap-1 text-12 text-secondary">
            <span className="font-medium text-primary">{linha.rotulo}</span>
            {avisos[linha.chave].map((trecho) => (
              <code key={trecho} className="rounded bg-surface-2 px-1 py-0.5 text-11 text-primary">
                {trecho}
              </code>
            ))}
          </p>
        ))}
        <p className="text-11 text-tertiary">Check before applying. Nothing was blocked — the decision is yours.</p>
      </div>
    </div>
  );
};
