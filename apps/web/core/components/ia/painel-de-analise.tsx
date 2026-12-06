/**
 * The result of the analysis on save, in the ticket modal (and below the
 * comment box, which has no modal).
 *
 * The order is that of someone reading in a hurry: first the score, then the short sentence that
 * summarizes, then what exactly is missing, and only then the ready-made passages and the
 * five whys. In `exigir` mode the blocking banner comes before everything, because
 * it is what explains why the button stopped.
 *
 * Nothing to say → the component does not exist. A disabled feature never gets here:
 * `useAnaliseDeChamado` decides.
 */
import { RefreshCw, Sparkles } from "lucide-react";
// plane imports
import { Button } from "@plane/propel/button";
import { cn } from "@plane/utils";
// components
import { CincoPorques } from "@/components/ia/cinco-porques";
import { ItensFaltantes } from "@/components/ia/itens-faltantes";
import { MedidorDeAceitacao } from "@/components/ia/medidor-de-aceitacao";
import { SugestoesDaIa } from "@/components/ia/sugestoes-da-ia";
// services
import type { TAnaliseDeChamado } from "@/services/analise-de-chamado.service";
import { itensFaltantesDosBlocos } from "@/services/analise-de-chamado.service";

type TPainelDeAnaliseProps = {
  analise: TAnaliseDeChamado | null;
  /** `mostrar_indicador` from the workspace configuration. */
  mostrarIndicador?: boolean;
  /** `exigir` mode with a score below the minimum: saving is locked. */
  bloqueado?: boolean;
  minimoAceitacao?: number;
  analisando?: boolean;
  aoReanalisar?: () => void;
  /** Pastes a suggested passage into the editor the analysis came from. */
  aoColar?: (trecho: string) => void;
  rotuloColar?: string;
  className?: string;
};

export const PainelDeAnalise = (props: TPainelDeAnaliseProps) => {
  const {
    analise,
    mostrarIndicador = true,
    bloqueado = false,
    minimoAceitacao,
    analisando = false,
    aoReanalisar,
    aoColar,
    rotuloColar,
    className,
  } = props;

  if (!analise) return null;

  const faltantes = itensFaltantesDosBlocos(analise.blocos);

  return (
    <div
      className={cn(
        "space-y-3 rounded-md border bg-surface-2 p-3",
        bloqueado ? "border-danger-strong" : "border-subtle",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="size-3.5 shrink-0 text-accent-primary" />
          <span className="text-11 font-medium text-tertiary">Requirements gathering analysis</span>
        </div>
        {aoReanalisar && (
          <Button
            variant="ghost"
            size="sm"
            onClick={aoReanalisar}
            loading={analisando}
            prependIcon={<RefreshCw />}
            className="shrink-0"
          >
            Analisar de novo
          </Button>
        )}
      </div>

      {bloqueado && (
        <p className="rounded-sm bg-danger-subtle px-2.5 py-1.5 text-12 text-danger-primary">
          This workspace requires {minimoAceitacao}% acceptance to save. Complete the items below and analyze again.
        </p>
      )}

      {mostrarIndicador && (
        <MedidorDeAceitacao aceitacao={analise.aceitacao} minimo={bloqueado ? minimoAceitacao : null} />
      )}

      {analise.feedback.trim().length > 0 && (
        <p className="whitespace-pre-wrap text-12 text-secondary">{analise.feedback}</p>
      )}

      <ItensFaltantes itens={faltantes} inicialmenteAberto rotulo={`O que falta (${faltantes.length})`} />

      <SugestoesDaIa sugestoes={analise.sugestoes} aoColar={aoColar} rotuloColar={rotuloColar} />

      <CincoPorques porques={analise.porques} />
    </div>
  );
};
