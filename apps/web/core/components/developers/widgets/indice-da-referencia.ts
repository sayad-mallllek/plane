/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TReferencia } from "@mateusseiboth/widgets-aviao/referencia-tipos";

export type TItemDoIndice = { id: string; titulo: string; termos: string[] };
export type TSecaoDoIndice = { id: string; titulo: string; itens: TItemDoIndice[] };

const normalize = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Without a search, everything appears; with a search, each word must be in some term. */
export function isItemDaBusca(termos: string[], busca: string): boolean {
  const palavras = normalize(busca).split(/\s+/).filter(Boolean);
  const texto = normalize(termos.join(" "));
  return palavras.every((palavra) => texto.includes(palavra));
}

/** Index sections, in page order. Those with items list one per hook, API, type, etc. */
const buildSecoes = (r: TReferencia): TSecaoDoIndice[] => [
  { id: "instalar", titulo: "Install the SDK", itens: [] },
  { id: "tutorial", titulo: "Tutorial: from zero to the home page", itens: [] },
  { id: "manifesto", titulo: "Manifest", itens: [] },
  { id: "permissoes", titulo: "Permissions", itens: [] },
  {
    id: "hooks",
    titulo: "Hooks",
    itens: r.hooks.map((h) => ({ id: `hook-${h.nome}`, titulo: h.nome, termos: [h.nome, h.descricao, h.permissao] })),
  },
  {
    id: "apis",
    titulo: "APIs",
    itens: r.apis.map((a) => ({
      id: `api-${a.nome}`,
      titulo: a.nome,
      termos: [a.nome, a.descricao, a.permissao, ...a.metodos.flatMap((m) => [m.nome, m.descricao])],
    })),
  },
  {
    id: "funcoes",
    titulo: "Functions",
    itens: r.funcoes.map((f) => ({ id: `funcao-${f.nome}`, titulo: f.nome, termos: [f.nome, f.descricao] })),
  },
  {
    id: "tipos",
    titulo: "Types",
    itens: r.tipos.map((t) => ({
      id: `tipo-${t.nome}`,
      titulo: t.nome,
      termos: [t.nome, t.descricao, ...t.campos.map((c) => c.nome)],
    })),
  },
  {
    id: "constantes",
    titulo: "Constants",
    itens: r.constantes.map((c) => ({ id: `constante-${c.nome}`, titulo: c.nome, termos: [c.nome, c.descricao] })),
  },
  { id: "ciclo-de-vida", titulo: "Lifecycle", itens: [] },
  { id: "eventos", titulo: "Events", itens: [] },
  { id: "erros", titulo: "Errors and codes", itens: [] },
  { id: "limites", titulo: "Limits", itens: [] },
];

/** A section enters the search by its title (with all items) or by the items that match. */
const filterSecao = (secao: TSecaoDoIndice, busca: string): TSecaoDoIndice | null => {
  if (isItemDaBusca([secao.titulo], busca)) return secao;
  const itens = secao.itens.filter((item) => isItemDaBusca(item.termos, busca));
  return itens.length > 0 ? { ...secao, itens } : null;
};

export const buildIndice = (r: TReferencia, busca: string): TSecaoDoIndice[] =>
  buildSecoes(r)
    .map((secao) => filterSecao(secao, busca))
    .filter((secao): secao is TSecaoDoIndice => secao !== null);
