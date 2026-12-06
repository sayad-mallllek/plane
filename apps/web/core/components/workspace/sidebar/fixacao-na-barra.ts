/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IWorkspaceSidebarNavigationItem } from "@plane/constants";
import {
  WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS,
  WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS_LINKS,
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS,
} from "@plane/constants";

/**
 * Single pinning rule for the sidebar. Every item in the catalog can be pinned
 * and unpinned by the user; an unpinned item leaves the sidebar and stays in the More menu.
 * The choice comes from `/sidebar-preferences/` (per user and per workspace).
 */
export type TPreferenciaDaBarra = { is_pinned?: boolean; sort_order?: number };
export type TPreferenciasDaBarra = Record<string, TPreferenciaDaBarra | undefined>;

// The Home page is the workspace entry point: it is the only item that never leaves the sidebar.
const CHAVES_SEMPRE_NA_BARRA = new Set(["home"]);

// Anyone who never touched the preferences sees the sidebar as it always was.
const CHAVES_FIXADAS_POR_PADRAO = new Set([
  "your_work",
  "drafts",
  "projects",
  "all-work-items",
  "global-intake",
  "visits",
  "contatos",
  "mural",
  "wiki",
  "ouvidoria",
  "denuncias",
  "curriculos",
  "pos-atendimento",
  "links-uteis",
  "reports",
]);

/** Personal items, in the order they appear in the sidebar when no order is saved. */
export const ITENS_PESSOAIS_DA_BARRA: IWorkspaceSidebarNavigationItem[] = [
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["stickies"],
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["your-work"],
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["drafts"],
];

/**
 * They open the Workspace block, before Systems (customer request, 23/10/2026):
 * Request/Triage and All tickets. The order saved by the user wins.
 */
const CHAVES_QUE_ABREM_O_ESPACO = ["global-intake", "all-work-items"];

/** Workspace block items, in the default sidebar order. */
export const ITENS_DO_ESPACO_NA_BARRA: IWorkspaceSidebarNavigationItem[] = [
  ...CHAVES_QUE_ABREM_O_ESPACO.map((chave) => WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS[chave]),
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["projects"],
  ...WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS_LINKS.filter((item) => !CHAVES_QUE_ABREM_O_ESPACO.includes(item.key)),
];

/** Everything the More menu offers for pinning and unpinning. */
export const ITENS_DO_MENU_MAIS: IWorkspaceSidebarNavigationItem[] = [
  ...ITENS_PESSOAIS_DA_BARRA,
  ...ITENS_DO_ESPACO_NA_BARRA,
];

export const isItemFixadoNaBarra = (key: string, preferencias: TPreferenciasDaBarra): boolean =>
  CHAVES_SEMPRE_NA_BARRA.has(key) || (preferencias[key]?.is_pinned ?? CHAVES_FIXADAS_POR_PADRAO.has(key));

const readOrdem = (key: string, preferencias: TPreferenciasDaBarra) => preferencias[key]?.sort_order ?? 0;

const withEstado = <T extends { key: string }>(itens: T[], preferencias: TPreferenciasDaBarra) =>
  itens.map((item) => ({
    ...item,
    is_pinned: isItemFixadoNaBarra(item.key, preferencias),
    sort_order: readOrdem(item.key, preferencias),
  }));

/** What shows in the sidebar: only pinned items, in the saved order (the catalog breaks ties). */
export const buildItensDaBarra = <T extends { key: string }>(itens: T[], preferencias: TPreferenciasDaBarra) =>
  withEstado(itens, preferencias)
    .filter((item) => item.is_pinned)
    .sort((a, b) => a.sort_order - b.sort_order);

/** What shows in the More menu: pinned first, then unpinned, each group in the saved order. */
export const buildItensDoMenuMais = <T extends { key: string }>(itens: T[], preferencias: TPreferenciasDaBarra) =>
  withEstado(
    itens.filter((item) => !CHAVES_SEMPRE_NA_BARRA.has(item.key)),
    preferencias
  ).sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || a.sort_order - b.sort_order);
