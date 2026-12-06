/**
 * One of the two sides of the "Improve with AI" comparison, with the differences
 * highlighted.
 *
 * The same list of passages feeds both columns: the author's side shows what
 * is equal and what **was removed**; the AI side, what is equal and what **was added**.
 * It comes from the same comparison, so the two columns tell the same story — what
 * disappears on one side is exactly what appears on the other.
 */
// plane imports
import { cn } from "@plane/utils";
// helpers
import type { TTipoDeTrecho, TTrechoDeDiferenca } from "@/helpers/diferenca-de-texto.helper";

/** The author's side shows what was removed; the AI side, what was added. */
type TLado = Exclude<TTipoDeTrecho, "igual">;

const REALCE: Record<TTipoDeTrecho, string> = {
  igual: "",
  saiu: "rounded-sm bg-danger-subtle text-danger-primary line-through decoration-1",
  entrou: "rounded-sm bg-success-subtle text-success-primary",
};

type TTextoComDiferencasProps = {
  trechos: TTrechoDeDiferenca[];
  lado: TLado;
  className?: string;
};

export const TextoComDiferencas = (props: TTextoComDiferencasProps) => {
  const { trechos, lado, className } = props;

  // The position where each passage starts is the only stable identity it
  // has: two passages can repeat type and text, never the starting point.
  let posicao = 0;
  const visiveis = trechos
    .filter((trecho) => trecho.tipo === "igual" || trecho.tipo === lado)
    .map((trecho) => {
      const chave = `${posicao}-${trecho.tipo}`;
      posicao += trecho.texto.length;
      return { chave, tipo: trecho.tipo, texto: trecho.texto };
    });

  if (visiveis.length === 0)
    return <p className={cn("text-13 italic text-placeholder", className)}>No text on this side.</p>;

  return (
    <p className={cn("whitespace-pre-wrap break-words text-13 leading-relaxed text-secondary", className)}>
      {visiveis.map((trecho) => (
        <span key={trecho.chave} className={REALCE[trecho.tipo]}>
          {trecho.texto}
        </span>
      ))}
    </p>
  );
};
