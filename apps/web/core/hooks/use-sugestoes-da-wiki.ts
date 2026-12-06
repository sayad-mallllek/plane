/**
 * Wiki suggestions in the request modal.
 *
 * `useSugestoesDaWiki` searches while the person describes the problem: it waits
 * 600 ms after the last keystroke and only asks the server with three words or
 * more. `useSugestaoDeSolucao` is an action (the click on "Suggest solution"), hence
 * `useSWRMutation`, as in `useMelhoriaDeTexto`.
 */
import { useCallback } from "react";
import useSWR from "swr";
import useSWRMutation from "swr/mutation";
// components
import {
  ATRASO_DA_BUSCA_NA_WIKI_MS,
  isHoraDeBuscarNaWiki,
  type TSugestaoDaWiki,
  type TSugestaoDeSolucao,
} from "@/components/solicitacao/sugestoes-da-wiki";
// hooks
import useDebounce from "@/hooks/use-debounce";
// services
import wikiSugestoesService from "@/services/wiki-sugestoes.service";

const OPCOES = {
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  shouldRetryOnError: false,
  keepPreviousData: true,
};

export const useSugestoesDaWiki = (workspaceSlug: string | undefined, texto: string, projectId?: string) => {
  const textoParado = useDebounce(texto, ATRASO_DA_BUSCA_NA_WIKI_MS);
  const chave =
    workspaceSlug && isHoraDeBuscarNaWiki(textoParado)
      ? ["SUGESTOES_DA_WIKI", workspaceSlug, textoParado, projectId ?? ""]
      : null;

  const { data, error, isLoading, isValidating, mutate } = useSWR<TSugestaoDaWiki[]>(
    chave,
    () => wikiSugestoesService.listSugestoes(workspaceSlug ?? "", textoParado, projectId),
    OPCOES
  );

  return {
    /** `undefined` while there has been no search (short text) or it has not come back. */
    sugestoes: chave ? data : undefined,
    textoBuscado: textoParado,
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch: mutate,
  };
};

type TPedidoDeSolucao = { texto: string; paginaIds: string[] };

export const useSugestaoDeSolucao = (workspaceSlug: string | undefined) => {
  const { data, error, isMutating, trigger, reset } = useSWRMutation(
    workspaceSlug ? ["SUGESTAO_DE_SOLUCAO_DA_WIKI", workspaceSlug] : null,
    (_chave: unknown, { arg }: { arg: TPedidoDeSolucao }): Promise<TSugestaoDeSolucao> =>
      wikiSugestoesService.resolveSugestao(workspaceSlug ?? "", arg.texto, arg.paginaIds)
  );

  const ask = useCallback(async (pedido: TPedidoDeSolucao) => trigger(pedido), [trigger]);

  return { solucao: data, data, error, isMutating, ask, reset };
};
