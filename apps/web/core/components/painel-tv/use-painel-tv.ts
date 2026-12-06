/**
 * TV panel hooks: the data (SWR + event stream + safety
 * reload), the clock, tab rotation, automatic scrolling of lists
 * long and the sound alert for a stalled client.
 *
 * The TV stays on all day and nobody reloads it: everything here assumes
 * the page will not be touched for hours.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { loadPainel, openStreamDoPainel, type ErroDoPainel } from "@/services/painel-tv.service";
import { proximaAba } from "./painel-helpers";
import { createAudioContext, playAlertaUrgente, readAlertasNovos } from "./alerta-sonoro";

/** Safety net: if the event stream drops, the screen still updates. */
const RECARGA_DE_SEGURANCA_MS = 60_000;
/** The service desk repeated the alert every 5 minutes while there was a stalled client. */
const REPETICAO_DO_ALERTA_MS = 5 * 60_000;

type Consulta = Record<string, string | number | null | undefined>;

export function usePainelDados<T>(
  workspaceSlug: string,
  caminho: string,
  opcoes: { chave: string | null; params?: Consulta }
) {
  const params = opcoes.params ?? {};
  const chaveDoCache = ["PAINEL_TV", workspaceSlug, caminho, opcoes.chave ?? "sessao", JSON.stringify(params)];
  const { data, error, isLoading, isValidating, mutate } = useSWR<T, ErroDoPainel>(
    chaveDoCache,
    () => loadPainel<T>(workspaceSlug, caminho, { chave: opcoes.chave, params }),
    { revalidateOnFocus: false, keepPreviousData: true, refreshInterval: RECARGA_DE_SEGURANCA_MS }
  );

  const recarregar = useCallback(() => void mutate(), [mutate]);

  // // The event stream warns "something changed"; the screen decides when to ask.
  useEffect(() => {
    let agendado: ReturnType<typeof setTimeout> | null = null;
    const fechar = openStreamDoPainel(workspaceSlug, opcoes.chave, () => {
      if (agendado) return;
      agendado = setTimeout(() => {
        agendado = null;
        recarregar();
      }, 800);
    });
    return () => {
      if (agendado) clearTimeout(agendado);
      fechar();
    };
  }, [workspaceSlug, opcoes.chave, recarregar]);

  return { data, error, isLoading, isFetching: isValidating, refetch: recarregar };
}

/**
 *  * Who this panel is: workspace name and how it got in (key or session).
 * Does not change while the TV is on, so it is read once.
 */
export function useEspacoDoPainel(workspaceSlug: string, chave: string | null) {
  const { data } = useSWR<{ workspace: { slug: string; name: string }; via: string; chave: string | null }>(
    ["PAINEL_TV_ME", workspaceSlug, chave ?? "sessao"],
    () => loadPainel(workspaceSlug, "/me/", { chave }),
    { revalidateOnFocus: false, revalidateIfStale: false }
  );
  return data ?? null;
}

/** Header clock time, updated every 10 s. */
export function useRelogio(): Date {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), 10_000);
    return () => clearInterval(relogio);
  }, []);
  return agora;
}

/** How long ago the data arrived, in seconds. */
export function useIdadeDosDados(geradoEm: string | undefined, agora: Date): number | null {
  return useMemo(() => {
    if (!geradoEm) return null;
    const instante = new Date(geradoEm).getTime();
    return Number.isNaN(instante) ? null : Math.max(0, Math.round((agora.getTime() - instante) / 1000));
  }, [geradoEm, agora]);
}

/**
 * Automatic tab rotation, with the switch progress bar. `progresso`
 * goes from 0 to 1 within each lap.
 */
export function useRotacao(total: number, intervaloSeg: number) {
  const [indice, setIndice] = useState(0);
  const [progresso, setProgresso] = useState(0);
  const [pausada, setPausada] = useState(false);

  useEffect(() => {
    if (pausada || total <= 1) return;
    const passoMs = 100;
    const passos = Math.max(1, (intervaloSeg * 1000) / passoMs);
    let contador = 0;
    const pulso = setInterval(() => {
      contador += 1;
      if (contador >= passos) {
        contador = 0;
        setIndice((atual) => proximaAba(atual, total));
      }
      setProgresso(contador / passos);
    }, passoMs);
    return () => clearInterval(pulso);
  }, [total, intervaloSeg, pausada]);

  // A list that shrank (tab disappears) must not leave the index out of range.
  useEffect(() => {
    setIndice((atual) => (total > 0 && atual >= total ? 0 : atual));
  }, [total]);

  return {
    indice,
    progresso,
    pausada,
    alternarPausa: () => setPausada((p) => !p),
    escolher: (novo: number) => {
      setIndice(novo);
      setProgresso(0);
    },
  };
}

const VELOCIDADE_DA_ROLAGEM_PX = 1;
const PAUSA_NA_PONTA_MS = 2_500;

/**
 * Automatic scrolling of a long list: scrolls down slowly to the end, waits and returns to the
 * top. Only runs when the content does not fit - a short list stays still.
 */
export function useRolagemAutomatica<T extends HTMLElement>(dependencia: unknown) {
  const referencia = useRef<T | null>(null);

  useEffect(() => {
    const alvo = referencia.current;
    if (!alvo) return;
    let paradaAte = Date.now() + PAUSA_NA_PONTA_MS;
    let descendo = true;

    const passo = () => {
      if (!referencia.current) return;
      const elemento = referencia.current;
      const sobra = elemento.scrollHeight - elemento.clientHeight;
      if (sobra <= 8 || Date.now() < paradaAte) return;
      const limite = descendo ? sobra : 0;
      const proximo = elemento.scrollTop + (descendo ? VELOCIDADE_DA_ROLAGEM_PX : -VELOCIDADE_DA_ROLAGEM_PX);
      elemento.scrollTop = proximo;
      if ((descendo && proximo >= limite) || (!descendo && proximo <= limite)) {
        descendo = !descendo;
        paradaAte = Date.now() + PAUSA_NA_PONTA_MS;
      }
    };

    const pulso = setInterval(passo, 40);
    return () => clearInterval(pulso);
  }, [dependencia]);

  return referencia;
}

/** Urgent alert sound: plays on what is new and repeats while there is any. */
export function useAlertaSonoro(alertaIds: string[], comecarLigado: boolean) {
  const [somAtivo, setSomAtivo] = useState(false);
  const contexto = useRef<AudioContext | null>(null);
  const jaAvisados = useRef<Set<string>>(new Set());
  const chave = alertaIds.join(",");

  const tocar = useCallback(() => {
    if (contexto.current) playAlertaUrgente(contexto.current);
  }, []);

  const ativarSom = useCallback(() => {
    contexto.current ??= createAudioContext();
    void contexto.current?.resume();
    setSomAtivo(!!contexto.current);
    tocar();
  }, [tocar]);

  useEffect(() => {
    const atuais = chave ? chave.split(",") : [];
    const novos = readAlertasNovos(jaAvisados.current, atuais);
    jaAvisados.current = new Set(atuais);
    if (somAtivo && novos.length) tocar();
  }, [chave, somAtivo, tocar]);

  useEffect(() => {
    if (!somAtivo || !chave) return;
    const repeticao = setInterval(tocar, REPETICAO_DO_ALERTA_MS);
    return () => clearInterval(repeticao);
  }, [somAtivo, chave, tocar]);

  // `?som=1` in the URL only counts as intent: the browser still requires a click,
  // and the button stays lit waiting for it.
  const querSom = comecarLigado && !somAtivo;

  return { somAtivo, querSom, ativarSom, desativarSom: () => setSomAtivo(false) };
}
