/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR, { mutate as mutateGlobal } from "swr";
// services
import { IssueService } from "@/services/issue";
import {
  homePainelService,
  type TChamadosPorSistema,
  type TEventoDaHome,
  type TMetricaDoMes,
  type TPerfilDaHome,
  type TPeriodoDoPainel,
  type TSerieDeChamados,
  type TTarefaDaHome,
} from "@/services/home-painel.service";

const PREFIXO = "HOME_PAINEL_";

/** Switching the period keeps the previous chart on screen until the new one arrives. */
const SWR_OPTIONS = { revalidateOnFocus: false, keepPreviousData: true } as const;

/** What every panel hook exposes, in the format of the web's other data hooks. */
function usePainelQuery<T>(chave: string | null, buscar: () => Promise<T>) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(chave, chave ? buscar : null, SWR_OPTIONS);
  return { data, error, isLoading, isFetching: isValidating, refetch: mutate };
}

const buildChave = (slug: string | undefined, ...partes: string[]) =>
  slug ? [PREFIXO, slug, ...partes].join("_") : null;

/** Revalidates the whole panel: completing a task changes the series, the metrics and the activity. */
export const refreshPainelDaHome = () => mutateGlobal((key) => typeof key === "string" && key.startsWith(PREFIXO));

export const useSerieDeChamados = (slug: string | undefined, periodo: TPeriodoDoPainel) =>
  usePainelQuery<TSerieDeChamados>(buildChave(slug, "SERIE", periodo), () => homePainelService.serie(slug!, periodo));

export const useTarefasDaHome = (slug: string | undefined) =>
  usePainelQuery<TTarefaDaHome[]>(buildChave(slug, "TAREFAS"), () => homePainelService.tarefas(slug!));

export const useMetricasDoMes = (slug: string | undefined) =>
  usePainelQuery<TMetricaDoMes[]>(buildChave(slug, "METRICAS"), () => homePainelService.metricasDoMes(slug!));

export const useChamadosPorSistema = (slug: string | undefined, periodo: TPeriodoDoPainel) =>
  usePainelQuery<TChamadosPorSistema>(buildChave(slug, "SISTEMAS", periodo), () =>
    homePainelService.chamadosPorSistema(slug!, periodo)
  );

export const usePerfilDaHome = (slug: string | undefined) =>
  usePainelQuery<TPerfilDaHome>(buildChave(slug, "PERFIL"), () => homePainelService.perfil(slug!));

export const useAtividadeDaHome = (slug: string | undefined) =>
  usePainelQuery<TEventoDaHome[]>(buildChave(slug, "ATIVIDADE"), () => homePainelService.atividade(slug!));

const issueService = new IssueService();

/**
 * Completing a task means moving the ticket to the system's completion stage,
 * through the same board route: the role's transition rule applies here too.
 */
export function useCompleteTarefa(slug: string | undefined) {
  const [idEmConclusao, setIdEmConclusao] = useState<string | null>(null);

  const completeTarefa = async (tarefa: TTarefaDaHome) => {
    if (!slug || !tarefa.pode_concluir || !tarefa.completed_state_id) return;
    setIdEmConclusao(tarefa.id);
    try {
      await issueService.patchIssue(slug, tarefa.project_id, tarefa.id, { state_id: tarefa.completed_state_id });
      await refreshPainelDaHome();
    } finally {
      setIdEmConclusao(null);
    }
  };

  return { completeTarefa, idEmConclusao };
}
