/**
 * "Comment and move": saves the comment and, only if it went in, changes the
 * stage. The server requires a comment after the last stage change
 * (`issue.require_comment_to_move`), so order matters.
 */
export type TPassosDaMovimentacao = {
  /** `true` when the comment was saved. */
  comentar: () => Promise<boolean>;
  mover: (stateId: string) => Promise<void>;
};

export const sendComentarioEMovimentacao = async (
  { comentar, mover }: TPassosDaMovimentacao,
  stateId: string
): Promise<boolean> => {
  if (!(await comentar())) return false;
  try {
    await mover(stateId);
    return true;
  } catch {
    return false;
  }
};
