/**
 * Attached video player. Opens at a reading width, never exceeds the
 * editor or the screen height, and whoever edits drags the edge to adjust.
 * Only the width is saved: the height follows the video proportion.
 */
import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";
import { LARGURA_DO_VIDEO, clampLarguraDoVideo } from "@/helpers/largura-do-video";

type Props = {
  name: string;
  sourceUrl: string;
  largura: number | null;
  isEditable: boolean;
  onResize: (largura: number) => void;
};

function useLarguraArrastavel(onResize: (largura: number) => void) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const [arrastada, setArrastada] = useState<number | null>(null);

  const onPointerDown = (evento: ReactPointerEvent<HTMLDivElement>) => {
    const caixa = caixaRef.current;
    if (!caixa) return;
    evento.preventDefault();
    evento.stopPropagation();
    const inicioX = evento.clientX;
    const inicio = caixa.getBoundingClientRect().width;
    const maximo = caixa.parentElement?.clientWidth ?? inicio;
    let atual = Math.round(inicio);

    const onMove = (movimento: PointerEvent) => {
      atual = clampLarguraDoVideo(inicio + movimento.clientX - inicioX, maximo);
      setArrastada(atual);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setArrastada(null);
      onResize(atual);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return { caixaRef, arrastada, onPointerDown };
}

export function VideoDoAnexo({ name, sourceUrl, largura, isEditable, onResize }: Props) {
  const { caixaRef, arrastada, onPointerDown } = useLarguraArrastavel(onResize);
  const larguraVisivel = arrastada ?? largura ?? LARGURA_DO_VIDEO.PADRAO;

  return (
    <div ref={caixaRef} className="group relative max-w-full" style={{ width: larguraVisivel }}>
      <video
        controls
        preload="metadata"
        src={sourceUrl}
        aria-label={name}
        className="block h-auto max-h-[60vh] w-full rounded-sm bg-black object-contain"
      >
        {/* A video uploaded by the user has no captions; the empty track keeps the player accessible. */}
        <track kind="captions" />
      </video>
      {isEditable && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize video"
          tabIndex={-1}
          onPointerDown={onPointerDown}
          className="absolute top-1/2 -right-1 h-12 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-layer-3 opacity-0 transition-opacity group-hover:opacity-100"
        />
      )}
    </div>
  );
}
