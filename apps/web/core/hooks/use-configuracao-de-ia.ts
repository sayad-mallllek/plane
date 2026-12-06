/**
 * AI requirements configuration for the workspace.
 *
 * Read once and shared by every screen that consults the AI — SWR
 * merges requests by key, so calling this hook in six components
 * is still a single request.
 *
 * With no response (route does not exist yet, error, network down) the contract
 * defaults apply. That does not "turn on" anything by itself: the analysis route also degrades to
 * empty, and an empty response draws nothing.
 */
import { useCallback } from "react";
import useSWR from "swr";
// services
import type { TConfiguracaoDeIa, TConfiguracaoDeIaLida } from "@/services/configuracao-de-ia.service";
import configuracaoDeIaService, { CONFIGURACAO_DE_IA_PADRAO } from "@/services/configuracao-de-ia.service";

export const CONFIGURACAO_DE_IA_KEY = (workspaceSlug: string) => `CONFIGURACAO_DE_IA_${workspaceSlug}`;

export const useConfiguracaoDeIa = (workspaceSlug: string | undefined) => {
  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refetch,
  } = useSWR<TConfiguracaoDeIaLida>(
    workspaceSlug ? CONFIGURACAO_DE_IA_KEY(workspaceSlug) : null,
    workspaceSlug ? () => configuracaoDeIaService.ler(workspaceSlug) : null,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
    }
  );

  /**
   * Saves and updates the cache with what the server returned — not with what was
   * sent. The write is partial and the server merges; only it knows the result.
   */
  const salvar = useCallback(
    async (valores: Partial<TConfiguracaoDeIa>) => {
      if (!workspaceSlug) return;
      const salva = await configuracaoDeIaService.salvar(workspaceSlug, valores);
      await refetch(salva, { revalidate: false });
      return salva;
    },
    [workspaceSlug, refetch]
  );

  return {
    /** Never `undefined`: with no response the contract defaults apply. */
    configuracao: (data ?? CONFIGURACAO_DE_IA_PADRAO) as TConfiguracaoDeIa,
    /**
     * `undefined` while unknown. Only worth warning that there is no AI on the
     * server after the server has confirmed there is none.
     */
    iaDisponivel: data?.ia_disponivel,
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch,
    salvar,
  };
};
