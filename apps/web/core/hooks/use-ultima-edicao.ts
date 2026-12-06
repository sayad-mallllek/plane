/**
 * Last time someone touched the ticket — and who it was.
 *
 * The product owner allowed editing the title and description on the condition that
 * it be marked that an edit happened and by whom. The line "Last edited by So-and-so
 * N days ago" came from the version history, which only knows the description: when
 * there was no version at all, it fell back to the creator and the creation date and
 * announced as "last edit" something that was never edited.
 *
 * The truth is in the activity trail, where the server records `name` on
 * each title change and `description` on each body editing session.
 */
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useMember } from "@/hooks/store/use-member";

export type TEdicaoRegistrada = {
  /** When the ticket was last edited. */
  at: Date;
  /** Who edited; undefined when the user is no longer in the workspace. */
  byDisplayName: string | undefined;
};

/** Audit-trail fields that count as "edited the ticket". */
const CAMPOS_DE_EDICAO = new Set(["name", "description"]);

export const useUltimaEdicao = (issueId: string | undefined): TEdicaoRegistrada | undefined => {
  const {
    activity: { getActivitiesByIssueId, getActivityById },
  } = useIssueDetail();
  const { getUserDetails } = useMember();

  if (!issueId) return undefined;

  // The trail arrives in chronological order: the most recent edit is the first one that
  // appears going from back to front.
  const atividades = getActivitiesByIssueId(issueId) ?? [];
  for (let i = atividades.length - 1; i >= 0; i--) {
    const atividade = getActivityById(atividades[i]);
    if (!atividade?.field || !CAMPOS_DE_EDICAO.has(atividade.field) || !atividade.created_at) continue;
    return {
      at: new Date(atividade.created_at),
      byDisplayName: getUserDetails(atividade.actor)?.display_name,
    };
  }

  return undefined;
};
