/**
 * Who logs hours in the ticket activity.
 *
 * Logging hours is work on the ticket: whoever edits any ticket
 * (`issue.edit.all`) logs on all of them; whoever edits their own logs on the
 * tickets they are assigned to. The screen does not decide by role level.
 */
import { isIssueEditAllowed } from "@/lib/permissoes/regras-de-chamado";

type Pergunta = { can: (acao: string) => boolean; isAssigned: boolean; isIntakeIssue: boolean };

export const isWorklogAllowed = ({ can, isAssigned, isIntakeIssue }: Pergunta): boolean =>
  !isIntakeIssue && (can("issue.edit.all") || (isAssigned && isIssueEditAllowed(can)));
