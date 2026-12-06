/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The service sidebar has a fixed width (w-72): title + five icons
// do not fit and the last one got cut off. Add and Bulk messaging stay visible; what is
// for management goes to the "More actions" menu, each item by its chat action.
import type { PermissoesDoAtendimento } from "@/components/chat/permissoes-do-atendimento";

export const ACOES_DO_GESTOR = ["gerenciador", "dashboard", "configuracoes"] as const;

export type AcaoDoGestor = (typeof ACOES_DO_GESTOR)[number];

type PermissoesDoMenu = Pick<PermissoesDoAtendimento, "canVerTodas" | "canVerRelatorios" | "hasConfiguracao">;

const PERMISSAO_DO_ITEM: Record<AcaoDoGestor, (p: PermissoesDoMenu) => boolean> = {
  gerenciador: (p) => p.canVerTodas,
  dashboard: (p) => p.canVerRelatorios,
  configuracoes: (p) => p.hasConfiguracao,
};

export const findAcoesDoMenu = (permissoes: PermissoesDoMenu): readonly AcaoDoGestor[] =>
  ACOES_DO_GESTOR.filter((acao) => PERMISSAO_DO_ITEM[acao](permissoes));
