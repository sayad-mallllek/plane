/**
 * The side-by-side comparison of "Improve with AI" — Part 3 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * The button used to replace the text on its own and announce "content updated". In
 * production it announced that with the proposal byte-for-byte equal to the original:
 * it lied. Now **the AI proposes and the author decides** — nothing enters the editor without
 * a click on "Use the AI's".
 *
 * The window order is that of whoever is going to choose: the before/after score as
 * a quick reference, the two texts side by side with the differences highlighted, and
 * in the footer — attached to the buttons — the warnings about what the AI may have lost
 * or made up, which is the information that makes the choice worth anything.
 */
import { useMemo } from "react";
import { Sparkles, X } from "lucide-react";
// plane imports
import { Button } from "@plane/propel/button";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
// components
import { AceitacaoAntesEDepois } from "@/components/ia/aceitacao-antes-e-depois";
import { AvisosDaMelhoria } from "@/components/ia/avisos-da-melhoria";
import { TextoComDiferencas } from "@/components/ia/texto-com-diferencas";
// helpers
import { diferencaEntreHtml, temDiferenca } from "@/helpers/diferenca-de-texto.helper";
// services
import type { TMelhoriaDeTexto } from "@/services/ai.service";

type TComparacaoDeMelhoriaProps = {
  aberta: boolean;
  melhoria: TMelhoriaDeTexto | null;
  /** "Keep mine": closes and does not touch the editor. */
  aoManter: () => void;
  /** "Use the AI's": the only path that writes to the editor. */
  aoAplicar: (proposta: string) => void;
};

type TColunaProps = {
  titulo: string;
  legenda: string;
  children: React.ReactNode;
};

const Coluna = ({ titulo, legenda, children }: TColunaProps) => (
  <section className="flex min-w-0 flex-col rounded-md border border-subtle">
    <header className="flex items-baseline justify-between gap-2 border-b border-subtle px-3 py-2">
      <h4 className="text-12 font-medium text-primary">{titulo}</h4>
      <span className="shrink-0 text-11 text-tertiary">{legenda}</span>
    </header>
    <div className="max-h-[45vh] overflow-y-auto px-3 py-2.5">{children}</div>
  </section>
);

export const ComparacaoDeMelhoria = (props: TComparacaoDeMelhoriaProps) => {
  const { aberta, melhoria, aoManter, aoAplicar } = props;

  const trechos = useMemo(() => (melhoria ? diferencaEntreHtml(melhoria.original, melhoria.proposta) : []), [melhoria]);

  if (!melhoria) return null;

  // The words are the same: the AI only touched the markup (lists, bold).
  // It is worth applying, but whoever reads needs to know why the two columns look equal.
  const soFormatacao = !temDiferenca(trechos);

  return (
    <ModalCore isOpen={aberta} handleClose={aoManter} position={EModalPosition.CENTER} width={EModalWidth.VXL}>
      {/*
        React's event bubbles up the component tree, not the DOM one: even
        coming out in a portal, an `Enter` here would reach the form that hosted the
        button — and the comment box submits the comment on `Enter`. Choosing the
        proposal by keyboard must not publish anything.
      */}
      <div role="presentation" className="flex flex-col gap-4 p-5" onKeyDown={(evento) => evento.stopPropagation()}>
        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-primary" />
            <div className="min-w-0">
              <h3 className="text-base font-medium text-primary">Compare with the AI proposal</h3>
              <p className="text-12 text-tertiary">Nothing was changed. Read both texts and choose which one stays.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={aoManter}
            aria-label="Close without changing the text"
            className="shrink-0 rounded-sm p-1 text-tertiary transition-colors hover:bg-layer-transparent-hover hover:text-primary"
          >
            <X className="size-4" />
          </button>
        </header>

        <AceitacaoAntesEDepois aceitacao={melhoria.aceitacao} />

        <div className="grid gap-3 md:grid-cols-2">
          <Coluna titulo="Your text" legenda="struck through = removed">
            <TextoComDiferencas trechos={trechos} lado="saiu" />
          </Coluna>
          <Coluna titulo="AI proposal" legenda="green = added">
            <TextoComDiferencas trechos={trechos} lado="entrou" />
          </Coluna>
        </div>

        {soFormatacao && (
          <p className="text-12 text-tertiary">
            The words are the same on both sides: the AI only changed the formatting.
          </p>
        )}

        <footer className="flex flex-col gap-3 border-t border-subtle pt-3 sm:flex-row sm:items-center sm:justify-between">
          <AvisosDaMelhoria avisos={melhoria.avisos} className="min-w-0 sm:max-w-xl" />
          <div className="flex shrink-0 items-center justify-end gap-2 sm:ml-auto">
            <Button variant="secondary" size="sm" onClick={aoManter}>
              Keep mine
            </Button>
            <Button variant="primary" size="sm" onClick={() => aoAplicar(melhoria.proposta)}>
              Use the AI's
            </Button>
          </div>
        </footer>
      </div>
    </ModalCore>
  );
};
