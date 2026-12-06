import type { SolicitacaoAberta } from "@/components/inbox/global/modo-da-gaveta";

/**
 * The address of a request, one for all screens: the global Triage with
 * the drawer open. The system's triage does not work as a destination: its list is per
 * tab and does not include the request "In service" (portal and ombudsman), and the item
 * outside the list was swapped for the first one.
 */
export const buildLinkDaTriagemGlobal = (workspaceSlug: string): string => `/${workspaceSlug}/global-intake/`;

export const buildLinkDaSolicitacao = (workspaceSlug: string, { projectId, issueId }: SolicitacaoAberta): string =>
  `${buildLinkDaTriagemGlobal(workspaceSlug)}?projectId=${projectId}&inboxIssueId=${issueId}`;

/** The request that the link opens; with only the system, the link is to its triage. */
export const readSolicitacaoDoLink = (parametros: Pick<URLSearchParams, "get">): SolicitacaoAberta | null => {
  const projectId = parametros.get("projectId");
  const issueId = parametros.get("inboxIssueId");
  return projectId && issueId ? { projectId, issueId } : null;
};
