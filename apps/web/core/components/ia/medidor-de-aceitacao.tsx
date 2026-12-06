/**
 * Acceptance meter: how much of the Lesson 18-3 checklist the ticket already meets.
 *
 * The score comes from the deterministic checklist on the model side, not from the conversation —
 * that is why it is worth showing as a number. Without a score (`null`) the meter does not appear:
 * an invented zero would be worse than silence.
 */
import { CircularProgressIndicator } from "@plane/ui";
import { cn } from "@plane/utils";

type TMedidorDeAceitacaoProps = {
  aceitacao: number | null;
  /** Only in `exigir` mode: the line the ticket needs to cross to save. */
  minimo?: number | null;
  className?: string;
};

type TFaixa = {
  ate: number;
  traco: string;
  texto: string;
  rotulo: string;
};

/** From worst to best: the first band that fits wins. */
const FAIXAS: TFaixa[] = [
  { ate: 49, traco: "stroke-danger-primary", texto: "text-danger-primary", rotulo: "Requirements incomplete" },
  { ate: 79, traco: "stroke-warning-primary", texto: "text-warning-primary", rotulo: "Could be better" },
  { ate: 100, traco: "stroke-success-primary", texto: "text-success-primary", rotulo: "Ready to become a test" },
];

const faixaDe = (aceitacao: number): TFaixa => FAIXAS.find((faixa) => aceitacao <= faixa.ate) ?? FAIXAS[2];

export const MedidorDeAceitacao = (props: TMedidorDeAceitacaoProps) => {
  const { aceitacao, minimo, className } = props;

  if (aceitacao === null) return null;

  const faixa = faixaDe(aceitacao);
  const abaixoDoMinimo = typeof minimo === "number" && aceitacao < minimo;

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <CircularProgressIndicator size={44} strokeWidth={4} percentage={aceitacao} strokeColor={faixa.traco}>
        <span className={cn("text-11 font-semibold", faixa.texto)}>{aceitacao}</span>
      </CircularProgressIndicator>
      <div className="min-w-0">
        <p className="text-13 font-medium text-primary">{aceitacao}% acceptance</p>
        <p className={cn("text-11", abaixoDoMinimo ? "text-danger-primary" : "text-tertiary")}>
          {abaixoDoMinimo ? `Minimum required in this workspace: ${minimo}%` : faixa.rotulo}
        </p>
      </div>
    </div>
  );
};
