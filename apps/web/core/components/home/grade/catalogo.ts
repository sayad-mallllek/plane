/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// components
import { MuralHomeSection } from "@/components/mural/home-section";
import { AtividadeDaHome } from "@/components/home/painel/atividade";
import { ChamadosPorSistema } from "@/components/home/painel/chamados-por-sistema";
import { DetalhesDaHome } from "@/components/home/painel/detalhes";
import { PerfilDaHome } from "@/components/home/painel/perfil";
import { SerieDeChamados } from "@/components/home/painel/serie-de-chamados";
import { TarefasDaHome } from "@/components/home/painel/tarefas";
// local imports
import type { TWidgetDaHome } from "@/components/home/grade/tipos";

/**
 * Catalog of the native home widgets. The ORDER here is the default layout (what
 * "Restore default" gives back and what whoever never touched it sees). A new native widget is
 * one more entry: it shows up at the end of the grid of whoever already organized theirs.
 * The key is saved in each person's preferences: do not rename it.
 */
export const WIDGETS_NATIVOS: TWidgetDaHome[] = [
  {
    chave: "mural",
    titulo: "Message board",
    descricao: "The new messages in the workspace.",
    tamanhoPadrao: "1/1",
    origem: "nativo",
    componente: MuralHomeSection,
  },
  {
    chave: "meus_chamados",
    titulo: "My tickets",
    descricao: "Opened and closed per day, by week, month or quarter.",
    tamanhoPadrao: "2/3",
    origem: "nativo",
    componente: SerieDeChamados,
  },
  {
    chave: "perfil",
    titulo: "Profile",
    descricao: "Your role and the numbers of the month.",
    tamanhoPadrao: "1/3",
    origem: "nativo",
    componente: PerfilDaHome,
  },
  {
    chave: "tarefas",
    titulo: "Tasks",
    descricao: "Your open tickets with a due date.",
    tamanhoPadrao: "2/3",
    origem: "nativo",
    componente: TarefasDaHome,
  },
  {
    chave: "chamados_por_sistema",
    titulo: "Tickets by system",
    descricao: "Which systems the open tickets of the period are in.",
    tamanhoPadrao: "1/3",
    origem: "nativo",
    componente: ChamadosPorSistema,
  },
  {
    chave: "atividade",
    titulo: "Activity",
    descricao: "What you did on tickets.",
    tamanhoPadrao: "2/3",
    origem: "nativo",
    componente: AtividadeDaHome,
  },
  {
    chave: "detalhes",
    titulo: "Details",
    descricao: "Workspace join date, team, systems, last access and manager.",
    tamanhoPadrao: "1/3",
    origem: "nativo",
    componente: DetalhesDaHome,
  },
];
