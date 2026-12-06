/**
 * Bridge between SWR (React) and the ghost text extension (ProseMirror).
 *
 * The `@plane/editor` editor mounts the extensions only once — swapping the array
 * afterwards recreates nothing. That is why the extension does not receive the suggestion as a value:
 * it receives a stable *source*, owner of its own state, which notifies ProseMirror
 * whenever the suggestion changes.
 */
import { useEffect, useMemo } from "react";
import { createGhostTextExtension } from "@plane/editor";
import type { TGhostTextSource } from "@plane/editor";

type TFonteControlavel = TGhostTextSource & {
  /** Publishes the suggestion coming from the AI, respecting what was already refused. */
  publicar: (sugestao: string) => void;
};

const criarFonte = (): TFonteControlavel => {
  const ouvintes = new Set<() => void>();
  let texto = "";
  // suggestion refused with Esc: do not show exactly the same one again
  let descartada = "";

  const avisar = () => ouvintes.forEach((ouvinte) => ouvinte());

  const definir = (novo: string) => {
    if (texto === novo) return;
    texto = novo;
    avisar();
  };

  return {
    getSnapshot: () => texto,
    subscribe: (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
    onAccept: () => {
      texto = "";
      descartada = "";
      // outside the key that fired: dispatching inside the command breaks the editor
      queueMicrotask(avisar);
    },
    onDismiss: (recusada) => {
      texto = "";
      descartada = recusada;
      queueMicrotask(avisar);
    },
    publicar: (sugestao) => definir(sugestao === descartada ? "" : sugestao),
  };
};

export const useTextoFantasmaEditor = (sugestao: string) => {
  const fonte = useMemo(criarFonte, []);

  useEffect(() => {
    fonte.publicar(sugestao);
  }, [fonte, sugestao]);

  /** Stable on purpose: the editor reads the array only on creation. */
  const extensoes = useMemo(() => [createGhostTextExtension(fonte)], [fonte]);

  return { extensoes };
};
