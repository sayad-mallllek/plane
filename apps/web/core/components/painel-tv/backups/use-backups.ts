/**
 * Hooks of the interactive backups panel: the filters (which live in the URL, so the
 * panel can be shared by link), the history of an entity
 * × system cell and the shortcut to the backup plugin, when the workspace has it.
 *
 * The pure rules stay in `backups-helpers.ts`; here there is only React and network.
 */
import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import { findPluginDeBackup, loadPainel, type ErroDoPainel } from "@/services/painel-tv.service";
import {
  buildBuscaDosFiltros,
  readFiltrosDaUrl,
  type FiltrosDoBackup,
  type THistoricoDeBackups,
} from "./backups-helpers";

/** The same window the route accepts. */
const DIAS_MAXIMO = 30;

export type CelulaDoBackup = { entidadeId: string; entidade: string; sistema: number | null };

/**
 * The filters and the day window, kept in the URL. `replaceState` instead of
 * navigation: the TV must not gain browser history on every click.
 */
export function useFiltrosDeBackup(diasDaUrl: number | null) {
  const [busca, setBusca] = useState(() => (typeof window === "undefined" ? "" : window.location.search));
  const [dias, setDias] = useState<number | null>(diasDaUrl);

  const filtros = useMemo(() => readFiltrosDaUrl(busca), [busca]);

  const gravar = useCallback((parciais: Partial<FiltrosDoBackup>, novosDias: number | null) => {
    const atual = typeof window === "undefined" ? "" : window.location.search;
    const nova = buildBuscaDosFiltros(atual, parciais, novosDias);
    if (typeof window !== "undefined")
      window.history.replaceState(null, "", nova ? `?${nova}` : window.location.pathname);
    setBusca(nova);
  }, []);

  const aplicar = useCallback((parciais: Partial<FiltrosDoBackup>) => gravar(parciais, dias), [gravar, dias]);

  const trocarDias = useCallback(
    (valor: number) => {
      const limitado = Math.min(Math.max(1, Math.floor(valor) || 1), DIAS_MAXIMO);
      setDias(limitado);
      gravar({}, limitado);
    },
    [gravar]
  );

  return { filtros, dias, aplicar, trocarDias };
}

/** The history of the open cell. Only fetches when a cell is chosen. */
export function useHistoricoDeBackups(workspaceSlug: string, chave: string | null, celula: CelulaDoBackup | null) {
  const { data, error, isLoading } = useSWR<THistoricoDeBackups, ErroDoPainel>(
    celula ? ["PAINEL_TV_HISTORICO", workspaceSlug, celula.entidadeId, celula.sistema ?? "todos"] : null,
    () =>
      loadPainel<THistoricoDeBackups>(workspaceSlug, "/backups/historico/", {
        chave,
        params: { entidade: celula!.entidadeId, sistema: celula!.sistema, dias: 180 },
      }),
    { revalidateOnFocus: false }
  );

  return { historico: data, error, isLoading };
}

/** The workspace backup plugin, when whoever is looking can see it. */
export function usePluginDeBackup(logado: boolean) {
  const { data } = useSWR(logado ? "PAINEL_TV_PLUGIN_BACKUP" : null, findPluginDeBackup, {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  return data ?? null;
}
