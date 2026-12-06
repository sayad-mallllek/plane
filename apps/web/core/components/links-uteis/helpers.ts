/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Building the address of each card. Pure, so the test runs without a browser.

import type { TCartaoDeLink } from "@/services/links-uteis.service";

/** Card path: the ready-made one from the API, or the one built with the chosen value. */
export const readCaminhoDoCartao = (cartao: TCartaoDeLink, valor: string): string => {
  const campo = cartao.campo;
  if (!campo) return cartao.caminho;
  const escolhido = valor.trim();
  if (!escolhido) return "";
  return `${campo.prefixo}${encodeURIComponent(escolhido)}${campo.sufixo}`;
};

/**
 * Address that goes to the clipboard. It comes from the ORIGIN the screen
 * is opened on: a fixed address here would make the team send "localhost" to the customer.
 */
export const buildEndereco = (origem: string, caminho: string): string =>
  caminho ? `${origem.replace(/\/$/, "")}${caminho}` : "";

/** Initial field value: the first option when there is a list, otherwise empty. */
export const readValorInicial = (cartao: TCartaoDeLink): string => cartao.campo?.opcoes[0]?.valor ?? "";
