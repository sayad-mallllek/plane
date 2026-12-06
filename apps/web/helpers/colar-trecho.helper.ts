/**
 * Pastes an AI-suggested excerpt into the editor the analysis came from.
 *
 * The editor's `insertText` gives up when there is no selection (`if (empty) return`),
 * and at click time the focus is on the button, not on the text. So the
 * reliable path is the deterministic one: read the document, append the excerpt at the end and
 * rewrite it asking for emission — it is the editor's `onChange` that notifies the form.
 */
import type { EditorRefApi } from "@plane/editor";

type TRefDeEditor = { current: EditorRefApi | null };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

const escapar = (texto: string): string => texto.replace(/[&<>]/g, (caractere) => ESCAPES[caractere]);

/** One line, one paragraph — the excerpt comes as plain text. */
const comoParagrafos = (trecho: string): string =>
  trecho
    .split("\n")
    .map((linha) => `<p>${escapar(linha)}</p>`)
    .join("");

/** A newly created editor holds `<p></p>`; appending to that would leave an empty line. */
const VAZIOS = ["", "<p></p>"];

export const colarTrechoNoEditor = (editorRef: TRefDeEditor) => (trecho: string) => {
  const editor = editorRef.current;
  if (!editor) return;
  const atual = editor.getDocument().html ?? "";
  const base = VAZIOS.includes(atual.trim()) ? "" : atual;
  editor.setEditorValue(`${base}${comoParagrafos(trecho)}`, true);
};
