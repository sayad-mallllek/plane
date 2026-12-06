/**
 * Who edits the content of a triage request.
 *
 * The request PATCH in api-ts accepts `intake.review` or `intake.create`.
 * The screen restricts a bit more: whoever triages edits any one; whoever opens
 * requests edits only the one they opened. No role level here.
 */
type Pergunta = { can: (acao: string) => boolean; isOwner: boolean };

export const isIntakeEditAllowed = ({ can, isOwner }: Pergunta): boolean =>
  can("intake.review") || (isOwner && can("intake.create"));
