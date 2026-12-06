/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

export type TPeriodoDoPainel = "semana" | "mes" | "trimestre";

export type TPontoDaSerie = { data: string; abertos: number; encerrados: number };

export type TSerieDeChamados = {
  periodo: TPeriodoDoPainel;
  dias: TPontoDaSerie[];
  total_abertos: number;
  total_encerrados: number;
};

export type TChamadoDoPainel = {
  id: string;
  name: string;
  /** Annual number ("12-2026"); null while the ticket has not been numbered. */
  numero: string | null;
  sequence_id: number;
  project_id: string;
  project_identifier: string;
  project_name: string;
};

export type TTarefaDaHome = TChamadoDoPainel & {
  entity_name: string | null;
  priority: string;
  target_date: string | null;
  state_name: string | null;
  /** System completion stage: where the checkbox takes the ticket. */
  completed_state_id: string | null;
  /** The person's role allows taking the ticket to completion (the same rule as the board). */
  pode_concluir: boolean;
};

/** One of the four metrics of the month, already chosen by role and formatted by the API. */
export type TMetricaDoMes = { rotulo: string; valor: string; complemento: string | null };

export type TSistemaDoPainel = {
  project_id: string;
  project_name: string;
  project_identifier: string;
  total: number;
};

export type TChamadosPorSistema = { periodo: TPeriodoDoPainel; sistemas: TSistemaDoPainel[] };

export type TSistemaDaPessoa = { id: string; name: string; identifier: string };

export type TPerfilDaHome = {
  id: string;
  nome: string;
  display_name: string;
  email: string;
  avatar_url: string | null;
  papel: string;
  equipe: string | null;
  entrou_em: string | null;
  sistemas: TSistemaDaPessoa[];
  /** Ready summary: `texto` when the list does not fit; otherwise up to six tags and the remainder. */
  sistemas_resumo: { texto: string | null; etiquetas: TSistemaDaPessoa[]; restantes: number };
  ultimo_acesso: string | null;
  gestor: string | null;
};

export type TTipoDeEvento = "abertura" | "etapa" | "conclusao" | "comentario" | "solicitacao_atendida";

export type TEventoDaHome = {
  id: string;
  tipo: TTipoDeEvento;
  criado_em: string;
  chamado: TChamadoDoPainel;
  etapa?: string | null;
  comentario?: string;
};

/**
 * Home page panel: each card has its own route, so it loads and
 * fails on its own, without holding the whole screen on the slowest card.
 */
class HomePainelService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private read<T>(slug: string, rota: string, params?: Record<string, string | number>): Promise<T> {
    return this.get(`/api/workspaces/${slug}/home/${rota}/`, { params }).then((r) => r?.data as T);
  }

  serie(slug: string, periodo: TPeriodoDoPainel) {
    return this.read<TSerieDeChamados>(slug, "serie-de-chamados", { periodo });
  }

  tarefas(slug: string) {
    return this.read<TTarefaDaHome[]>(slug, "tarefas");
  }

  metricasDoMes(slug: string) {
    return this.read<TMetricaDoMes[]>(slug, "metricas-do-mes");
  }

  chamadosPorSistema(slug: string, periodo: TPeriodoDoPainel) {
    return this.read<TChamadosPorSistema>(slug, "chamados-por-sistema", { periodo });
  }

  perfil(slug: string) {
    return this.read<TPerfilDaHome>(slug, "perfil");
  }

  atividade(slug: string, limit = 12) {
    return this.read<TEventoDaHome[]>(slug, "atividade", { limit });
  }
}

export const homePainelService = new HomePainelService();
