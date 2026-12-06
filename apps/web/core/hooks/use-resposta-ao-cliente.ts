/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * The queue of concluded portal tickets that do not yet have a reply to the customer.
 *
 * Concluding a ticket happens through many paths — dragging on the board,
 * changing the state in the detail, in the peek, in the spreadsheet, via triage, in bulk.
 * Intercepting each of them would mean leaving one out the next day, so NOTHING
 * is intercepted here: the server decides, and it knows how to derive the pending item
 * (portal origin + concluded state + no reply + not dismissed).
 *
 * This hook only asks "is there something to reply to?" at two moments: when opening the
 * workspace and whenever the realtime bus signals that THIS
 * user touched some ticket — which every conclusion path publishes.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { useUser } from "@/hooks/store/user";
import { useRealtimeRefetch } from "@/hooks/use-realtime";
import { portalRespostaService, type TRespostaPendente } from "@/services/portal-resposta.service";

export function useRespostaAoCliente(workspaceSlug: string | undefined) {
  // Closing the window with the "X" resolves nothing, but it also must not reopen on every
  // event: the ticket stays pending and reappears in the next session.
  const [adiados, setAdiados] = useState<string[]>([]);
  const emVoo = useRef(false);

  const chave = workspaceSlug ? `PORTAL_RESPOSTAS_PENDENTES_${workspaceSlug}` : null;
  const { data, mutate } = useSWR<TRespostaPendente[]>(
    chave,
    chave ? () => portalRespostaService.pendentes(workspaceSlug!) : null,
    { revalidateOnFocus: false }
  );

  const { data: currentUser } = useUser();
  useRealtimeRefetch(
    (evento) => evento.entity === "issue" && !!currentUser?.id && evento.actor === currentUser.id,
    () => void mutate()
  );

  const atual = useMemo(() => (data ?? []).find((p) => !adiados.includes(p.issue_id)) ?? null, [data, adiados]);

  const adiar = useCallback(() => {
    if (atual) setAdiados((anteriores) => [...anteriores, atual.issue_id]);
  }, [atual]);

  /** Sends the reply; `undefined` as the text means finishing without replying. */
  const resolver = useCallback(
    async (texto?: string) => {
      if (!workspaceSlug || !atual || emVoo.current) return;
      emVoo.current = true;
      try {
        if (texto === undefined) await portalRespostaService.pular(workspaceSlug, atual.issue_id);
        else await portalRespostaService.responder(workspaceSlug, atual.issue_id, texto);
        await mutate();
      } finally {
        emVoo.current = false;
      }
    },
    [workspaceSlug, atual, mutate]
  );

  return { atual, pendentes: data ?? [], adiar, resolver };
}
