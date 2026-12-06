/**
 * What is still missing in the ticket according to the acceptance checklist of Lesson 18-3.
 *
 * It serves both moments of the requirements AI:
 *
 * - **while writing** (ghost text): a discreet line below the
 *     editor, collapsed by default, where the writer's eyes already are and without
 *     taking space from the text box;
 * - **on save** (analysis): already open, because at that point knowing *what* is
 *     missing is the reason the screen stopped.
 *
 * With an empty list — including when the AI is off — no border
 * or reserved space is left: the component simply does not exist.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
// plane imports
import { cn } from "@plane/utils";
// services
import type { TItemFaltante } from "@/services/sugestao-de-requisito.service";

type TItensFaltantesProps = {
  itens: TItemFaltante[];
  /** The analysis on save is born open; the ghost one, collapsed. */
  inicialmenteAberto?: boolean;
  /** Overrides the default count when the context calls for another name. */
  rotulo?: string;
  className?: string;
};

const rotuloDe = (total: number) =>
  total === 1 ? "1 item missing from the requirements" : `${total} items missing from the requirements`;

export const ItensFaltantes = (props: TItensFaltantesProps) => {
  const { itens, inicialmenteAberto = false, rotulo, className } = props;
  const [aberto, setAberto] = useState(inicialmenteAberto);

  if (itens.length === 0) return null;

  return (
    <div className={cn("text-11 text-tertiary", className)}>
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setAberto((anterior) => !anterior)}
        className="flex items-center gap-1 transition-colors hover:text-secondary"
      >
        {aberto ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        <span>{rotulo ?? rotuloDe(itens.length)}</span>
      </button>
      {aberto && (
        <ul className="mt-1 space-y-0.5 pl-4">
          {itens.map((item) => (
            <li key={`${item.bloco}-${item.item}`} className="flex gap-1.5">
              <span className="shrink-0 text-placeholder">{item.bloco}</span>
              <span>{item.item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
