/**
 * The systems a request is opened for: all of the workspace, for whoever
 * has `intake.create` (see `GET /workspaces/:slug/sistemas-para-solicitacao/`).
 * Single source for the standalone request modal and the ombudsman request.
 */
import useSWR from "swr";
import { InboxIssueService } from "@/services/inbox";

const inboxIssueService = new InboxIssueService();

export function useSistemasParaSolicitacao(workspaceSlug: string | undefined, enabled: boolean) {
  const isPronto = !!workspaceSlug && enabled;
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    isPronto ? `SISTEMAS_PARA_SOLICITACAO_${workspaceSlug}` : null,
    isPronto ? () => inboxIssueService.listSistemasParaSolicitacao(workspaceSlug) : null,
    { revalidateOnFocus: false }
  );
  return { data: data ?? [], error, isLoading, isFetching: isValidating, refetch: mutate };
}
