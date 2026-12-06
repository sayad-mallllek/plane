/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { attachClosestEdge, extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import type { Edge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import { EyeOff, GripVertical } from "lucide-react";
import { cn } from "@plane/utils";
// local imports
import { ROTULO_DO_TAMANHO, TAMANHOS_DE_WIDGET } from "@/components/home/grade/grade-rules";
import type { TItemDaGrade, TPassoDoTeclado, TTamanhoDeWidget } from "@/components/home/grade/grade-rules";
import type { TWidgetDaHome } from "@/components/home/grade/tipos";

/** Mark of the grid drags: only a grid item drops onto a grid item. */
export const TIPO_DO_ARRASTO = "widget-da-home";

/**
 * Width of each size. Below `md` everything is one column; at `md` the grid
 * has 2 columns (third and half become half width); from `lg` up, 6 columns.
 */
const CLASSE_DO_TAMANHO: Record<TTamanhoDeWidget, string> = {
  "1/3": "md:col-span-1 lg:col-span-2",
  "1/2": "md:col-span-1 lg:col-span-3",
  "2/3": "md:col-span-2 lg:col-span-4",
  "1/1": "md:col-span-2 lg:col-span-6",
};

/** Line showing where the widget will land, in the middle of the space between the cards. */
const CLASSE_DA_BORDA: Record<Edge, string> = {
  top: "inset-x-0 -top-3 h-0.5",
  bottom: "inset-x-0 -bottom-3 h-0.5",
  left: "inset-y-0 -left-3 w-0.5",
  right: "inset-y-0 -right-3 w-0.5",
};

/** Keyboard on the handle: arrows move one slot, Home and End go to the ends. */
const PASSO_POR_TECLA: Record<string, TPassoDoTeclado> = {
  ArrowLeft: "anterior",
  ArrowUp: "anterior",
  ArrowRight: "proximo",
  ArrowDown: "proximo",
  Home: "primeiro",
  End: "ultimo",
};

const BOTAO_DA_BARRA =
  "flex h-6 items-center justify-center rounded-md px-1.5 text-11 font-medium text-secondary hover:bg-layer-1 hover:text-primary focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:outline-none";

type TProps = {
  widget: TWidgetDaHome;
  item: TItemDaGrade;
  workspaceSlug: string;
  userId: string;
  idDaInstrucao: string;
  onMove: (chave: string, passo: TPassoDoTeclado) => void;
  onResize: (chave: string, tamanho: TTamanhoDeWidget) => void;
  onHide: (chave: string) => void;
};

function SeletorDeTamanho({ widget, item, onResize }: Pick<TProps, "widget" | "item" | "onResize">) {
  return (
    <div role="radiogroup" aria-label={`Size of ${widget.titulo}`} className="hidden items-center gap-0.5 md:flex">
      {TAMANHOS_DE_WIDGET.map((tamanho) => (
        <button
          key={tamanho}
          type="button"
          role="radio"
          aria-checked={item.tamanho === tamanho}
          title={`Width ${ROTULO_DO_TAMANHO[tamanho]}`}
          onClick={() => onResize(item.chave, tamanho)}
          className={cn(BOTAO_DA_BARRA, item.tamanho === tamanho && "bg-accent-subtle text-accent-primary")}
        >
          {ROTULO_DO_TAMANHO[tamanho]}
        </button>
      ))}
    </div>
  );
}

/**
 * A widget in the grid. The control bar (handle, size and hide) appears on
 * mouse hover or on focus, over the card border, so as not to compete for
 * space with the widget's own actions.
 */
export function ItemDaGrade({ widget, item, workspaceSlug, userId, idDaInstrucao, onMove, onResize, onHide }: TProps) {
  const refDoItem = useRef<HTMLLIElement>(null);
  const refDaAlca = useRef<HTMLButtonElement>(null);
  const [isArrastando, setIsArrastando] = useState(false);
  const [borda, setBorda] = useState<Edge | null>(null);
  const Componente = widget.componente;

  useEffect(() => {
    const elemento = refDoItem.current;
    const alca = refDaAlca.current;
    if (!elemento || !alca) return;
    return combine(
      draggable({
        element: elemento,
        dragHandle: alca,
        getInitialData: () => ({ tipo: TIPO_DO_ARRASTO, chave: item.chave }),
        onDragStart: () => setIsArrastando(true),
        onDrop: () => setIsArrastando(false),
      }),
      dropTargetForElements({
        element: elemento,
        canDrop: ({ source }) => source.data.tipo === TIPO_DO_ARRASTO && source.data.chave !== item.chave,
        getData: ({ input, element }) =>
          attachClosestEdge(
            { chave: item.chave },
            { input, element, allowedEdges: ["top", "bottom", "left", "right"] }
          ),
        onDrag: ({ self }) => setBorda(extractClosestEdge(self.data)),
        onDragLeave: () => setBorda(null),
        onDrop: () => setBorda(null),
      })
    );
  }, [item.chave]);

  const onKeyDownDaAlca = (evento: KeyboardEvent<HTMLButtonElement>) => {
    const passo = PASSO_POR_TECLA[evento.key];
    if (!passo) return;
    evento.preventDefault();
    onMove(item.chave, passo);
    // Reordering moves the node in the DOM and the browser takes focus away from it: give it back to the handle.
    requestAnimationFrame(() => refDaAlca.current?.focus());
  };

  return (
    <li
      ref={refDoItem}
      data-widget={item.chave}
      className={cn(
        "group/widget relative flex min-w-0 flex-col *:grow",
        CLASSE_DO_TAMANHO[item.tamanho],
        isArrastando && "opacity-40"
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute -top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-subtle bg-surface-1 p-0.5 opacity-0 shadow-raised-200 transition-opacity",
          "group-focus-within/widget:pointer-events-auto group-focus-within/widget:opacity-100 group-hover/widget:pointer-events-auto group-hover/widget:opacity-100",
          "dark:bg-layer-1",
          isArrastando && "invisible"
        )}
      >
        <button
          ref={refDaAlca}
          type="button"
          aria-label={`Move ${widget.titulo}`}
          aria-describedby={idDaInstrucao}
          onKeyDown={onKeyDownDaAlca}
          className={cn(BOTAO_DA_BARRA, "cursor-grab active:cursor-grabbing")}
        >
          <GripVertical aria-hidden className="size-3.5" />
        </button>
        <SeletorDeTamanho widget={widget} item={item} onResize={onResize} />
        <button
          type="button"
          aria-label={`Hide ${widget.titulo}`}
          title="Hide"
          onClick={() => onHide(item.chave)}
          className={BOTAO_DA_BARRA}
        >
          <EyeOff aria-hidden className="size-3.5" />
        </button>
      </div>
      {borda && <span aria-hidden className={cn("absolute rounded-full bg-accent-primary", CLASSE_DA_BORDA[borda])} />}
      <Componente workspaceSlug={workspaceSlug} userId={userId} chave={item.chave} tamanho={item.tamanho} />
    </li>
  );
}
