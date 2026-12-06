/**
 * Screen decisions about the ticket that combine more than one matrix action
 * (the same keys api-ts checks). No fixed role level here:
 * `can` vem de `useMyWorkspaceActions(slug)`.
 */
type TCan = (action: string) => boolean;

/** Edit tickets on the board, list, detail: whoever edits any, or their own. */
export const isIssueEditAllowed = (can: TCan): boolean => can("issue.edit.all") || can("issue.edit.own");

/** Delete: whoever deletes any ticket, or whoever opened this one and deletes their own. */
export const isIssueDeleteAllowed = (can: TCan, isCreator: boolean): boolean =>
  can("issue.delete.all") || (isCreator && can("issue.delete.own"));

/** Whoever opens ticket requests but does not create tickets (the "new" shortcut becomes "new request"). */
export const isIntakeOnlyOperator = (can: TCan): boolean => can("intake.create") && !can("issue.create");

/**
 * Whoever only opens requests sees the REQUEST modal on EVERY create
 * button or shortcut (sidebar, system triage, empty states, C key), never the
 * ticket one. Editing an existing ticket is not part of this switch.
 */
export const isSolicitacaoNoLugarDoChamado = (can: TCan, isEdicao: boolean): boolean =>
  !isEdicao && isIntakeOnlyOperator(can);
