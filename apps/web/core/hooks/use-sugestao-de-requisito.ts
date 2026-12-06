/**
 * AI requirements-gathering suggestion for the field being
 * written. Contract: `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * Three safeguards live here:
 *
 * 1. **Silence before asking.** Only after `ATRASO_MS` without typing does
 *    the SWR key change and the call go out. Asking on every keystroke is unusable
 *    and expensive.
 * 2. **Only the focused field asks.** The description context includes the title;
 *    without this lock, typing the title would fire both requests.
 * 3. **The checklist survives focus.** The ghost disappears when the person leaves the
 *    field, but "what is still missing" stays valid — it is kept in the last
 *    good response.
 */
import { useRef } from "react";
import useSWR from "swr";
// hooks
import useDebounce from "@/hooks/use-debounce";
// services
import type {
  TCampoDeRequisito,
  TItemFaltante,
  TPedidoDeSugestao,
  TSugestaoDeRequisito,
} from "@/services/sugestao-de-requisito.service";
import sugestaoDeRequisitoService, { SEM_SUGESTAO } from "@/services/sugestao-de-requisito.service";

export const SUGESTAO_DE_REQUISITO_KEY = (workspaceSlug: string, pedido: string) =>
  `SUGESTAO_DE_REQUISITO_${workspaceSlug}_${pedido}`;

/** Keyboard silence before asking the AI. */
const ATRASO_MS = 600;

/**
 * Below this there is nothing to suggest and the request would only waste the model. The
 * description is the exception: empty, with a decent title, is exactly when the
 * suggestion helps most.
 */
const TEM_SINAL: Record<TCampoDeRequisito, (pedido: TPedidoDeSugestao) => boolean> = {
  titulo: (pedido) => pedido.texto_atual.trim().length >= 3,
  descricao: (pedido) => pedido.texto_atual.trim().length >= 3 || (pedido.contexto.titulo ?? "").trim().length >= 5,
  comentario: (pedido) => pedido.texto_atual.trim().length >= 3,
};

type TParametros = {
  workspaceSlug: string | undefined;
  /** Normally "the field is focused". */
  habilitado: boolean;
  pedido: TPedidoDeSugestao;
};

export const useSugestaoDeRequisito = (params: TParametros) => {
  const { workspaceSlug, habilitado, pedido } = params;
  // last known list of pending items, for the checklist not to flash on blur
  const ultimoFaltando = useRef<TItemFaltante[]>([]);

  // no project or ticket: the route responds 400, there is nothing to check
  // permission against. Better not to ask than to collect errors.
  const temAlvo = Boolean(pedido.project_id || pedido.issue_id);
  const deveperguntar = Boolean(workspaceSlug) && habilitado && temAlvo && TEM_SINAL[pedido.campo](pedido);
  const pedidoSerializado = deveperguntar ? JSON.stringify(pedido) : null;
  const pedidoComAtraso = useDebounce(pedidoSerializado, ATRASO_MS);
  const corpo = deveperguntar ? pedidoComAtraso : null;

  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refetch,
  } = useSWR<TSugestaoDeRequisito>(
    workspaceSlug && corpo ? SUGESTAO_DE_REQUISITO_KEY(workspaceSlug, corpo) : null,
    workspaceSlug && corpo ? () => sugestaoDeRequisitoService.sugerir(workspaceSlug, JSON.parse(corpo)) : null,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateIfStale: false,
      shouldRetryOnError: false,
      // Keeps the previous suggestion on screen while the next one is on its way.
      // With `false` the data became undefined on every keystroke and the ghost flashed:
      // it appeared, vanished, appeared. Better a suggestion from a moment ago than
      // none — the new one comes in on top when it arrives.
      keepPreviousData: true,
    }
  );

  if (data?.faltando?.length) ultimoFaltando.current = data.faltando;

  const resposta = data ?? SEM_SUGESTAO;

  return {
    /** Text to draw in gray. Empty whenever the AI has nothing to say. */
    sugestao: habilitado ? resposta.sugestao : "",
    faltando: resposta.faltando.length > 0 ? resposta.faltando : ultimoFaltando.current,
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch,
  };
};
