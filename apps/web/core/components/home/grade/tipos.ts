/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ComponentType } from "react";
import type { TTamanhoDeWidget } from "@/components/home/grade/grade-rules";

/** What the grid hands to every widget, native or installed. */
export type TPropsDoWidget = {
  workspaceSlug: string;
  userId: string;
  chave: string;
  tamanho: TTamanhoDeWidget;
};

/**
 * Contract of a home widget. Native (registered in `catalogo.ts`) and
 * installed from the marketplace (mounted from `widget:<id>`) have the SAME shape: the
 * grid moves, turns on, turns off and resizes both the same way. The height is
 * free: each widget takes what its content asks for.
 */
export type TWidgetDaHome = {
  chave: string;
  titulo: string;
  descricao: string;
  tamanhoPadrao: TTamanhoDeWidget;
  /** `meu`: widget the person uploaded themselves, only on their own home. */
  origem: "nativo" | "instalado" | "meu";
  componente: ComponentType<TPropsDoWidget>;
};
