/**
 * The AI proposal for the text in the editor — Part 3 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * Like the analysis on save, this query is an **action**: it comes from clicking
 * "Improve with AI". Hence `useSWRMutation` (`trigger`/`isMutating`/`reset`) instead
 * of `useSWR` — the same library as the rest of the app, the side of it that exists
 * for mutation triggered by people.
 *
 * Difference of purpose compared to the siblings `useSugestaoDeRequisito` and
 * `useAnaliseDeChamado`: there the AI fails silent, because writing a ticket cannot
 * depend on it. Here someone clicked and is waiting — the failure **bubbles up**, and whoever
 * called turns it into a message. Silence, in this case, would be the defect that
 * Part 3 came to fix.
 */
import { useCallback, useMemo } from "react";
import useSWRMutation from "swr/mutation";
// services
import type { TAlvoDaMelhoria, TContextoDaMelhoria, TMelhoriaDeTexto } from "@/services/ai.service";
import { AIService } from "@/services/ai.service";

const aiService = new AIService();

export const MELHORIA_DE_TEXTO_KEY = (workspaceSlug: string, campo: string, alvo: string) =>
  `MELHORIA_DE_TEXTO_${workspaceSlug}_${campo}_${alvo}`;

type TParametros = {
  workspaceSlug: string | undefined;
  /** What the screen knows about the ticket; the server fills in from the database. */
  contexto?: TContextoDaMelhoria;
  alvo?: TAlvoDaMelhoria;
};

export const useMelhoriaDeTexto = (params: TParametros) => {
  const { workspaceSlug, contexto, alvo } = params;

  const chave = workspaceSlug
    ? MELHORIA_DE_TEXTO_KEY(workspaceSlug, alvo?.campo ?? "texto", alvo?.issue_id ?? alvo?.project_id ?? "")
    : null;

  const {
    data,
    error,
    isMutating,
    trigger,
    reset: descartar,
  } = useSWRMutation(chave, (_chave: string, { arg }: { arg: string }) =>
    aiService.improveText(workspaceSlug ?? "", arg, contexto, alvo)
  );

  /** Rejects when the provider fails: whoever clicked deserves to know. */
  const pedir = useCallback(
    async (html: string): Promise<TMelhoriaDeTexto | undefined> => {
      if (!chave) return undefined;
      return await trigger(html);
    },
    [chave, trigger]
  );

  return useMemo(
    () => ({
      melhoria: data ?? null,
      /** Button in "Melhorando…" while the AI responds. */
      melhorando: isMutating,
      pedir,
      descartar,
      error,
    }),
    [data, isMutating, pedir, descartar, error]
  );
};
