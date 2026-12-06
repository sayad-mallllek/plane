/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback } from "react";
import useSWR, { mutate as mutateGlobal } from "swr";
// components
import {
  isEventoDoResumoDaTriagem,
  isMarcarComoVisto,
  readResolvidasNaoVistas,
} from "@/components/inbox/global/resumo-da-triagem";
// hooks
import { useUser } from "@/hooks/store/user";
import { useRealtimeRefetch } from "@/hooks/use-realtime";
// services
import { InboxIssueService } from "@/services/inbox/inbox-issue.service";

const inboxIssueService = new InboxIssueService();

const buildChaveDoResumo = (slug: string) => `RESUMO_DA_TRIAGEM_${slug}`;

/**
 * The person's requests already resolved and not yet seen by them: the number on the
 * Request/Triage menu item. Revalidates when returning to the tab and when
 * a request or ticket change arrives through realtime.
 */
export function useResumoDaTriagem(slug: string | undefined) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    slug ? buildChaveDoResumo(slug) : null,
    slug ? () => inboxIssueService.readResumoDaTriagem(slug) : null,
    { revalidateOnFocus: true, refreshInterval: 5 * 60_000 }
  );
  useRealtimeRefetch(isEventoDoResumoDaTriagem, () => void mutate());
  return {
    resolvidasNaoVistas: readResolvidasNaoVistas(data),
    data,
    error,
    isLoading,
    isFetching: isValidating,
    refetch: mutate,
  };
}

type TSolicitacaoVista = { issueId: string; autorId: string | null | undefined; isResolvida: boolean };

/**
 * Marks as seen the resolved request that whoever opened it is looking at, and
 * puts in the menu the number the API returns right away. Someone else looking
 * does not mark anything.
 */
export function useVistoDaSolicitacao(slug: string | undefined) {
  const { data: usuario } = useUser();
  const userId = usuario?.id;
  const markVisto = useCallback(
    async ({ issueId, autorId, isResolvida }: TSolicitacaoVista) => {
      if (!slug || !isMarcarComoVisto({ autorId, userId, isResolvida })) return;
      try {
        const resumo = await inboxIssueService.markSolicitacaoVista(slug, issueId);
        await mutateGlobal(buildChaveDoResumo(slug), resumo, { revalidate: false });
      } catch (error) {
        // Marking as seen is just the menu number: failing must not get in the way of the screen.
        console.error("Failed to mark the request as seen", error);
      }
    },
    [slug, userId]
  );
  return { markVisto };
}
