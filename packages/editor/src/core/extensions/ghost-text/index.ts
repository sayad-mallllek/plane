/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const GHOST_TEXT_EXTENSION_NAME = "ghostText";

/**
 * Ghost text: the suggestion appears in gray ahead of the cursor and only enters the
 * document when the person accepts it with `Tab`. `Esc` discards it and continuing to
 * type replaces it.
 *
 * Whoever knows what to suggest (the AI) lives outside the editor. The extension receives an
 * external source and only draws what it says — so no network call
 * enters the editor package.
 */

export type TGhostTextSource = {
  /** Current suggestion. An empty string means "there is nothing to show". */
  getSnapshot: () => string;
  /** Registers a listener for changes; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Signals that the person accepted the suggestion with `Tab`. */
  onAccept?: (text: string) => void;
  /** Signals that the person dismissed the suggestion with `Esc`. */
  onDismiss?: (text: string) => void;
};

type TGhostTextOptions = {
  source: TGhostTextSource | null;
};

type TGhostTextState = {
  text: string;
};

const EMPTY_STATE: TGhostTextState = { text: "" };

const ghostTextPluginKey = new PluginKey<TGhostTextState>(GHOST_TEXT_EXTENSION_NAME);

const renderGhost = (text: string) => {
  const span = document.createElement("span");
  span.className = "pointer-events-none select-none whitespace-pre-wrap text-placeholder";
  span.setAttribute("data-ghost-text", "true");
  span.setAttribute("aria-hidden", "true");
  span.textContent = text;
  return span;
};

/**
 * The suggestion continues what has already been written, so it only makes sense at the end
 * of the document. In the middle of the text the ghost would lie about what it is
 * continuing — better not to show it.
 */
const atDocumentEnd = (state: EditorState) => state.selection.head >= state.doc.content.size - 1;

const readGhostText = (state: EditorState) => ghostTextPluginKey.getState(state)?.text ?? "";

/**
 * What is actually drawn on screen — this is what `Tab` accepts. Accepting
 * something the person cannot see would be worse than suggesting nothing.
 */
const visibleGhostText = (state: EditorState) => {
  // open selection = the person is choosing a passage, not writing
  if (!state.selection.empty || !atDocumentEnd(state)) return "";
  return readGhostText(state);
};

const buildDecorations = (state: EditorState) => {
  const text = visibleGhostText(state);
  if (!text) return DecorationSet.empty;
  const widget = Decoration.widget(state.selection.head, () => renderGhost(text), {
    side: 1,
    ignoreSelection: true,
    key: `${GHOST_TEXT_EXTENSION_NAME}-${text}`,
  });
  return DecorationSet.create(state.doc, [widget]);
};

const setGhostText = (editor: Editor, text: string) => {
  if (readGhostText(editor.state) === text) return;
  editor.view.dispatch(editor.state.tr.setMeta(ghostTextPluginKey, { text }));
};

/**
 * Inserts the suggestion without going through the HTML parser: the model returns plain
 * text and a `<` in the middle of a rule must not become markup.
 */
const insertGhostText = (editor: Editor, text: string) => {
  const chain = editor.chain();
  text.split("\n").forEach((line, index) => {
    if (index > 0) chain.splitBlock();
    if (line.length > 0) chain.insertContent({ type: "text", text: line });
  });
  return chain.run();
};

/**
 * Tab and Esc are handled here, and not in `addKeyboardShortcuts`, because only at this
 * point does the DOM event exist: without `stopPropagation` the Esc would reach
 * `document` and close the ticket modal instead of dismissing the suggestion.
 */
const ACTIONS: Record<string, (editor: Editor, source: TGhostTextSource | null, text: string) => boolean> = {
  Tab: (editor, source, text) => {
    source?.onAccept?.(text);
    setGhostText(editor, "");
    return insertGhostText(editor, text);
  },
  Escape: (editor, source, text) => {
    source?.onDismiss?.(text);
    setGhostText(editor, "");
    return true;
  },
};

/** The text this transaction inserted. Empty when it could not be determined. */
function textoInserido(tr: Transaction): string {
  let inserido = "";
  for (const passo of tr.steps) {
    const fatia = (passo as unknown as { slice?: { content: { size: number; textBetween: (de: number, ate: number, sep: string) => string } } }).slice;
    if (!fatia) return "";
    inserido += fatia.content.textBetween(0, fatia.content.size, "\n");
  }
  return inserido;
}

/**
 * Shortens the suggestion by what the person just typed.
 *
 * Whoever types the first letter of what was suggested sees the suggestion shrink instead
 * of vanishing. If what was typed does not match the start of it, the suggestion
 * stays as it is: it may be out of date for a moment, but vanishing and
 * flickering is worse — the new response arrives and replaces it.
 */
function consumirDigitado(tr: Transaction, texto: string): string {
  if (!texto) return "";
  const digitado = textoInserido(tr);
  // Deleted, or a step that is not a text insertion: keep what was there.
  if (!digitado) return texto;
  return texto.startsWith(digitado) ? texto.slice(digitado.length) : texto;
}

const createGhostTextPlugin = (editor: Editor, options: TGhostTextOptions) =>
  new Plugin<TGhostTextState>({
    key: ghostTextPluginKey,
    state: {
      init: () => EMPTY_STATE,
      apply: (tr, value) => {
        const meta = tr.getMeta(ghostTextPluginKey) as TGhostTextState | undefined;
        if (meta) return { text: meta.text };
        // The suggestion SURVIVES typing, on purpose. Erasing it on every key
        // and waiting for the next response made the text flicker and vanish the whole time
        // while writing — the request is to leave the previous one in place and
        // only replace it when the new one arrives.
        //
        // What typing does is CONSUME what was already written: whoever types the
        // first letter of the suggestion sees the suggestion shrink, not disappear.
        if (tr.docChanged) return { text: consumirDigitado(tr, value.text) };
        // Moving the cursor is another story: the continuation belonged to that point.
        if (tr.selectionSet) return EMPTY_STATE;
        return value;
      },
    },
    props: {
      decorations: (state) => buildDecorations(state),
      handleKeyDown: (view, event) => {
        const action = ACTIONS[event.key];
        if (!action) return false;
        const text = visibleGhostText(view.state);
        if (!text) return false;
        event.preventDefault();
        event.stopPropagation();
        return action(editor, options.source, text);
      },
    },
    view: (view) => {
      const { source } = options;
      if (!source) return {};

      let destroyed = false;
      const sync = () => {
        if (destroyed || view.isDestroyed) return;
        const text = source.getSnapshot();
        if (readGhostText(view.state) === text) return;
        view.dispatch(view.state.tr.setMeta(ghostTextPluginKey, { text }));
      };

      const unsubscribe = source.subscribe(sync);
      // outside the view construction: dispatching in here would break the editor
      queueMicrotask(sync);

      return {
        destroy: () => {
          destroyed = true;
          unsubscribe();
        },
      };
    },
  });

export const GhostTextExtension = Extension.create<TGhostTextOptions>({
  name: GHOST_TEXT_EXTENSION_NAME,
  // above the list keymap and the code block, which also want Tab
  priority: 1000,

  addOptions() {
    return { source: null };
  },

  addProseMirrorPlugins() {
    return [createGhostTextPlugin(this.editor, this.options)];
  },
});

/**
 * Public factory: consumers build the extension without needing tiptap as a
 * direct dependency.
 */
export const createGhostTextExtension = (source: TGhostTextSource) => GhostTextExtension.configure({ source });
