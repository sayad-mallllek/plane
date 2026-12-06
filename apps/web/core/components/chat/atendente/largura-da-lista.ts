/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Width of the service list, which the agent drags. Pure.

export const LARGURA_DA_LISTA = { min: 240, max: 560, padrao: 288 } as const;

/** localStorage key: the chosen width applies to later visits. */
export const CHAVE_DA_LARGURA = "chat:largura-da-lista";

const clamp = (valor: number) => Math.min(Math.max(valor, LARGURA_DA_LISTA.min), LARGURA_DA_LISTA.max);

export const clampLargura = (inicial: number, deslocamento: number): number => clamp(inicial + deslocamento);

export function readLarguraSalva(valor: string | null): number {
  const numero = Number(valor);
  return valor && Number.isFinite(numero) ? clamp(numero) : LARGURA_DA_LISTA.padrao;
}
