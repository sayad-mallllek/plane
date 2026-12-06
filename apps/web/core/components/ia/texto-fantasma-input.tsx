/**
 * Ghost text for single-line fields — `<input>` and `<textarea>`. The description
 * editor solves this with ProseMirror decoration, but an ordinary field
 * has nowhere to hang anything.
 *
 * The technique is an invisible copy of what has already been typed, drawn on top of the
 * field with the same typography and the same spacing; the suggestion comes right
 * after it, in gray, and so lands exactly in front of the cursor.
 *
 * Two situations in which it goes quiet instead of lying about the position: cursor
 * outside the end of the text, and a `textarea` that has already gone past one line. And if the text
 * exceeds the visible width, the `overflow-hidden` swallows the suggestion — it vanishes
 * silently, which is the right behavior.
 */
import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";
// plane imports
import { cn } from "@plane/utils";
// local imports
import { IndicadorDeConsulta } from "./indicador-de-consulta";

type TCampoDeTexto = HTMLInputElement | HTMLTextAreaElement;

type TTextoFantasmaInputProps = {
  valor: string;
  sugestao: string;
  /**
   * Right-side spacing class of the ghost. The field may have decorations on top of
   * it — the "37/255" counter of the title, a button — and the suggested text used to go
   * UNDER them, tangling everything. Each screen reserves what its decorations
   * take up; without a reservation, the ghost uses the full width.
   */
  reservaDireita?: string;
  /** Query in progress: shows a discreet spinner in the corner of the field. */
  consultando?: boolean;
  /** Where the spinner sits, when the right corner is already occupied. */
  classNameIndicador?: string;
  /** Mirror the spacing, border and typography classes of the wrapped field. */
  classNameCampo?: string;
  children: ReactNode;
  onAceitar: (texto: string) => void;
  onDescartar: () => void;
};

const ehCampoDeTexto = (alvo: EventTarget | null): alvo is TCampoDeTexto =>
  typeof (alvo as TCampoDeTexto | null)?.selectionStart === "number";

/**
 * A single-line `textarea` behaves like an `input`. If it broke a line, there is
 * nowhere to draw the continuation without getting the position wrong.
 */
const cabeEmUmaLinha = (campo: TCampoDeTexto) => {
  if (campo.tagName !== "TEXTAREA") return true;
  if (campo.value.includes("\n")) return false;
  const estilo = window.getComputedStyle(campo);
  const linha = Number.parseFloat(estilo.lineHeight);
  if (!Number.isFinite(linha) || linha <= 0) return false;
  const conteudo = campo.scrollHeight - Number.parseFloat(estilo.paddingTop) - Number.parseFloat(estilo.paddingBottom);
  return conteudo < linha * 1.5;
};

export const TextoFantasmaInput = (props: TTextoFantasmaInputProps) => {
  const { valor, sugestao, classNameCampo, reservaDireita, consultando, classNameIndicador, children, onAceitar, onDescartar } =
    props;
  const [cabe, setCabe] = useState(true);

  // The suggestion stays on screen while the next one is on its way — erasing it on every
  // key made the ghost blink. To stay RIGHT in that interval, it
  // shrinks by what was typed: whoever types the first letter of what was
  // suggested sees the suggestion shorten, not vanish.
  const valorNaSugestao = useRef(valor);
  const sugestaoAnterior = useRef(sugestao);
  if (sugestaoAnterior.current !== sugestao) {
    sugestaoAnterior.current = sugestao;
    valorNaSugestao.current = valor;
  }
  const digitadoDepois = valor.startsWith(valorNaSugestao.current)
    ? valor.slice(valorNaSugestao.current.length)
    : "";
  const visivel = sugestao.startsWith(digitadoDepois) ? sugestao.slice(digitadoDepois.length) : sugestao;

  const mostrar = visivel.length > 0 && cabe;

  const conferirCampo = (evento: SyntheticEvent) => {
    if (!ehCampoDeTexto(evento.target)) return;
    const campo = evento.target;
    setCabe(campo.selectionStart === campo.value.length && cabeEmUmaLinha(campo));
  };

  const aoTeclar = (evento: KeyboardEvent<HTMLDivElement>) => {
    if (!mostrar) return;
    if (evento.key === "Tab") {
      evento.preventDefault();
      onAceitar(valor + visivel);
      return;
    }
    if (evento.key === "Escape") {
      // without this, Esc would close the modal instead of dismissing the suggestion
      evento.preventDefault();
      evento.stopPropagation();
      onDescartar();
    }
  };

  return (
    <div
      // the interaction belongs entirely to the wrapped field; this container only listens to what
      // bubbles up from it to position the ghost and handle Tab/Esc
      role="presentation"
      className="relative"
      onKeyDown={aoTeclar}
      onKeyUp={conferirCampo}
      onSelect={conferirCampo}
      onClick={conferirCampo}
    >
      {children}
      {mostrar && (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre",
            classNameCampo,
            reservaDireita
          )}
        >
          <span className="invisible">{valor}</span>
          <span className="text-placeholder">{visivel}</span>
        </div>
      )}
      {consultando !== undefined && (
        <IndicadorDeConsulta
          consultando={consultando}
          compacto
          className={cn("pointer-events-none absolute top-1/2 right-2 z-[3] -translate-y-1/2", classNameIndicador)}
        />
      )}
    </div>
  );
};
