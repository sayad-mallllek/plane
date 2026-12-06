/**
 * What the analysis does with the result. Each mode carries a sentence saying
 * what happens in practice: the difference between them is not one of intensity but of
 * consequence, and only one of them stops someone from working.
 */
import { AlertTriangle } from "lucide-react";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { MODOS_DE_ANALISE, type TModoDeAnalise } from "@/services/configuracao-de-ia.service";

const DESCRICAO_DOS_MODOS: Record<TModoDeAnalise, { label: string; descricao: string }> = {
  avisar: {
    label: "Warn",
    descricao: "Shows what is missing and lets you save anyway. Recommended.",
  },
  exigir: {
    label: "Require",
    descricao: "Blocks saving while the score is below the minimum.",
  },
  silencioso: {
    label: "Silent",
    descricao: "Analyzes and stores the result without showing anything to whoever saves.",
  },
};

const OPCOES = MODOS_DE_ANALISE.map((modo) => ({
  value: modo,
  label: DESCRICAO_DOS_MODOS[modo].label,
  descricao: DESCRICAO_DOS_MODOS[modo].descricao,
}));

type Props = {
  valor: TModoDeAnalise;
  onChange: (modo: TModoDeAnalise) => void;
  minimoAceitacao: number;
  disabled?: boolean;
};

export function SeletorDeModo(props: Props) {
  const { valor, onChange, minimoAceitacao, disabled = false } = props;

  return (
    <div className="flex flex-col gap-3">
      <SelectPesquisavel<TModoDeAnalise>
        value={valor}
        onChange={onChange}
        opcoes={OPCOES}
        disabled={disabled}
        className="w-full max-w-sm"
      />
      <p className="text-13 text-secondary">{DESCRICAO_DOS_MODOS[valor].descricao}</p>

      {valor === "exigir" && !disabled && <AvisoDoModoExigir minimoAceitacao={minimoAceitacao} />}
    </div>
  );
}

/**
 * The only mode with a hard consequence deserves a notice as big as the
 * consequence: someone will be unable to open the ticket.
 */
function AvisoDoModoExigir({ minimoAceitacao }: { minimoAceitacao: number }) {
  return (
    <div className="flex items-start gap-3 rounded-md border border-warning-primary/40 bg-warning-subtle p-3">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-primary" />
      <div className="min-w-0 text-13 text-secondary">
        <p className="text-sm font-medium text-primary">This mode blocks saving</p>
        <p className="mt-0.5">
          Anyone who writes a ticket with a score below <strong>{minimoAceitacao}%</strong> cannot save until
          they improve the text. Use it when the team already knows the checklist; for a new team, prefer{" "}
          <strong>Warn</strong>.
        </p>
        <p className="mt-1">
          If the AI is down or takes too long, the ticket saves normally even in this mode: an unavailable
          service never blocks the work.
        </p>
      </div>
    </div>
  );
}
