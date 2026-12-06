/**
 * Row menu actions for a workspace member.
 *
 * Resetting a password, freezing and removing another person are what the member routes
 * check (`workspace.members`). Leaving the workspace from one's own row applies to everyone.
 */
export type TMemberAction = "reset-password" | "freeze" | "remove";

type TMemberRow = {
  canManageMembers: boolean;
  isCurrentUser: boolean;
  isSuspended: boolean;
};

export const buildMemberMenuActions = ({
  canManageMembers,
  isCurrentUser,
  isSuspended,
}: TMemberRow): TMemberAction[] => {
  const canActOnOther = canManageMembers && !isCurrentUser;
  const accountActions: TMemberAction[] = canActOnOther && !isSuspended ? ["reset-password", "freeze"] : [];
  const removeActions: TMemberAction[] = canActOnOther || isCurrentUser ? ["remove"] : [];
  return [...accountActions, ...removeActions];
};
