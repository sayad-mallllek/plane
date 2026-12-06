/** Reads for the urgent strip: the tickets and the Roles matrix that gives each one's department. */
import prisma from "@db";

/** Urgent tickets still open (not completed or cancelled), most recently touched first. */
export const findUrgentesAbertos = (workspaceId: string) =>
  prisma.issue.findMany({
    where: {
      workspaceId,
      priority: "urgent",
      deletedAt: null,
      isDraft: false,
      state: { group: { notIn: ["completed", "cancelled"] } },
    },
    include: {
      state: { select: { name: true, group: true, color: true } },
      project: { select: { id: true, identifier: true, name: true } },
      assignees: { where: { deletedAt: null }, select: { assigneeId: true } },
      // The originating request: clicking the strip opens triage until it is accepted.
      intakeIssues: { where: { deletedAt: null }, select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });

export const findFuncoesDoEspaco = (workspaceId: string) =>
  prisma.workflowRole.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true, name: true, level: true, permissions: true },
  });

export const findTransicoesPermitidas = (workspaceId: string) =>
  prisma.roleStateTransition.findMany({
    where: { workspaceId, allowed: true },
    select: { fromStateName: true, roleId: true },
  });

/** Each person's role in the workspace: their department. */
export const findFuncaoDosMembros = (workspaceId: string, memberIds: string[]) =>
  prisma.workspaceMember.findMany({
    where: { workspaceId, memberId: { in: memberIds }, deletedAt: null, workflowRoleId: { not: null } },
    select: { memberId: true, workflowRoleId: true },
  });
