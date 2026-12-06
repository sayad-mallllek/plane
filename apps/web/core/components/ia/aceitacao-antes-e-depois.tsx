/**
 * The checklist score before and after the AI proposal.
 *
 * It is a **reference, not a verdict** (Part 3 of the contract): the checklist does not decide
 * whether it is worth improving more — it informs whoever decides. That is why both meters
 * appear without `minimo`: no line to cross, no button locked because
 * of the number.
 *
 * Reuses the `MedidorDeAceitacao` from the save-time analysis, which already knows how to draw
 * the score and the band; only the labels that say which is which come in here. A provider
 * that does not return both scores draws nothing.
 */
import { ArrowRight } from "lucide-react";
// plane imports
import { cn } from "@plane/utils";
// components
import { MedidorDeAceitacao } from "@/components/ia/medidor-de-aceitacao";
// services
import type { TAceitacaoDaMelhoria } from "@/services/ai.service";

type TAceitacaoAntesEDepoisProps = {
  aceitacao: TAceitacaoDaMelhoria | null;
  className?: string;
};

export const AceitacaoAntesEDepois = (props: TAceitacaoAntesEDepoisProps) => {
  const { aceitacao, className } = props;

  if (!aceitacao) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-surface-2 px-3 py-2", className)}>
      <div>
        <p className="text-11 text-tertiary">Your text</p>
        <MedidorDeAceitacao aceitacao={aceitacao.antes} />
      </div>
      <ArrowRight className="size-4 shrink-0 text-tertiary" />
      <div>
        <p className="text-11 text-tertiary">With the AI proposal</p>
        <MedidorDeAceitacao aceitacao={aceitacao.depois} />
      </div>
      <p className="min-w-0 flex-1 text-11 text-tertiary">
        Checklist reference for requirements gathering. The score neither approves nor rejects anything — you decide.
      </p>
    </div>
  );
};
