/**
 * Database attached to the text (new intranet tests 3, 11/19/2026): the customer
 * backup is stored in the HTML as `<banco-anexo data-envio=…>`, and whoever opens
 * the text clicks to download. The backup server link expires every hour;
 * the block keeps only WHICH backup it is, and the link is generated on each click.
 *
 * The package only defines the node. The button (and the download) belongs to web, via `render`.
 */
import { Node, mergeAttributes } from "@tiptap/core";
import type { Editor, Range } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import type { ReactNode } from "react";

export const BANCO_ANEXO_NODE = "bancoAnexo";
export const BANCO_ANEXO_TAG = "banco-anexo";

export type TBancoAnexoAttrs = {
  envio: string | null;
  nome: string | null;
  entidade: string | null;
  sistema: string | null;
  recebidoEm: string | null;
};

const ATRIBUTOS: Record<keyof TBancoAnexoAttrs, string> = {
  envio: "data-envio",
  nome: "data-nome",
  entidade: "data-entidade",
  sistema: "data-sistema",
  recebidoEm: "data-recebido-em",
};

const buildAtributo = (chave: keyof TBancoAnexoAttrs) => ({
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute(ATRIBUTOS[chave]),
  renderHTML: (attrs: TBancoAnexoAttrs) => (attrs[chave] ? { [ATRIBUTOS[chave]]: attrs[chave] } : {}),
});

export type TBancoAnexoRender = (props: {
  attrs: TBancoAnexoAttrs;
  editable: boolean;
  remove: () => void;
}) => ReactNode;

export const createBancoAnexoExtension = ({ render }: { render: TBancoAnexoRender }) =>
  Node.create({
    name: BANCO_ANEXO_NODE,
    group: "block",
    atom: true,
    selectable: true,
    draggable: false,

    addAttributes() {
      return {
        envio: buildAtributo("envio"),
        nome: buildAtributo("nome"),
        entidade: buildAtributo("entidade"),
        sistema: buildAtributo("sistema"),
        recebidoEm: buildAtributo("recebidoEm"),
      };
    },

    parseHTML() {
      return [{ tag: BANCO_ANEXO_TAG }];
    },

    renderHTML({ HTMLAttributes }) {
      return [BANCO_ANEXO_TAG, mergeAttributes(HTMLAttributes)];
    },

    addNodeView() {
      return ReactNodeViewRenderer((props: NodeViewProps) => (
        <NodeViewWrapper>
          {render({
            attrs: props.node.attrs as TBancoAnexoAttrs,
            editable: props.editor.isEditable,
            remove: () => props.deleteNode(),
          })}
        </NodeViewWrapper>
      ));
    },
  });

/**
 * Replaces the typed "/banco" with the chosen database block, with a paragraph
 * right after it and the cursor in it: the block is atomic and, alone at the end of the text,
 * it would not let you write anything else.
 */
export const insertBancoAnexo = (editor: Editor, range: Range, attrs: TBancoAnexoAttrs) =>
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([{ type: BANCO_ANEXO_NODE, attrs }, { type: "paragraph" }])
    .run();
