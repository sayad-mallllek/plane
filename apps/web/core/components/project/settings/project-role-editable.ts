/**
 * Who can act on a row of the system member list.
 *
 * Changing the role and removing another person is what PATCH and DELETE
 * /projects/:id/members/:pk/ check (`member.manage`). Leaving the system from
 * one's own row applies to every member (POST /members/leave/).
 */
type TMemberRow = {
  canManageMembers: boolean;
  isCurrentUser: boolean;
};

type TRoleRow = TMemberRow & {
  /** The workspace admin has admin level in every system: their role in the system does not change. */
  isRowWorkspaceAdmin: boolean;
};

export const isProjectRoleEditable = ({ canManageMembers, isCurrentUser, isRowWorkspaceAdmin }: TRoleRow): boolean =>
  canManageMembers && !isCurrentUser && !isRowWorkspaceAdmin;

export const isProjectMemberRemovable = ({ canManageMembers, isCurrentUser }: TMemberRow): boolean =>
  canManageMembers || isCurrentUser;
