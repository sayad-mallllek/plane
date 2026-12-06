/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { RefreshCw } from "lucide-react";
import { BOTAO_SECUNDARIO, CABECALHO, CELULA, TABELA, formatDataHora } from "@/components/chat/disparo/estilos";
import { useFilaZapi } from "@/components/chat/disparo/use-disparo";
import type { ErroDoDisparo } from "@/services/disparo.service";

type Props = { slug: string; apiUrl: string };

/** What Z-API has not delivered yet. A stalled queue is usually the account phone disconnected. */
export function AbaFilaZapi({ slug, apiUrl }: Props) {
  const { data: fila, error, isLoading, isFetching, refetch } = useFilaZapi(apiUrl, slug);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button
          onClick={() => void refetch()}
          disabled={isFetching}
          className={`${BOTAO_SECUNDARIO} flex items-center gap-1`}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </button>
        <span className="text-12 text-tertiary">{fila.length} mensagem(ns) aguardando entrega.</span>
      </div>
      {isLoading && <p className="text-13 text-tertiary">Loading…</p>}
      {error && (
        <p className="text-13 text-danger-primary">
          {(error as ErroDoDisparo)?.detail || "Could not read the Z-API queue."}
        </p>
      )}
      {!isLoading && !error && fila.length === 0 && <p className="text-13 text-tertiary">The queue is empty.</p>}
      {fila.length > 0 && (
        <table className={TABELA}>
          <thead className={CABECALHO}>
            <tr>
              <th className={CELULA}>Created at</th>
              <th className={CELULA}>Telefone</th>
              <th className={CELULA}>Message</th>
            </tr>
          </thead>
          <tbody>
            {fila.map((item) => (
              <tr key={item.id ?? `${item.telefone}-${item.criadaEm}`} className="border-b border-subtle">
                <td className={CELULA}>{formatDataHora(item.criadaEm)}</td>
                <td className={`${CELULA} font-mono text-12`}>{item.telefone}</td>
                <td className={`${CELULA} line-clamp-2`}>{item.mensagem}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
