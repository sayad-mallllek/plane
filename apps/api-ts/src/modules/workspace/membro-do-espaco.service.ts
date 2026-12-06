// Workspace member as seen by the Settings > Members screen: detail, role change
// and removal. The `:pk` of these routes is the USER id (the same as in
// reset-password, freeze and `member.id` in the listing). The screen sent the
// association id, `updateMany` matched no one and the route answered 200 without
// saving. So here everything starts by finding the link and answers 404 without it.
import prisma from "@db";
import { syncFuncaoNosProjetos } from "@utils/permissions";

export const MEMBRO_NAO_ENCONTRADO = "Person not found in this workspace.";

const MEMBRO_INCLUDE = {
  member: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      displayName: true,
      avatar: true,
      avatarUrl: true,
    },
  },
  workflowRole: { select: { id: true, key: true, name: true, level: true } },
} as const;

type Db = Pick<typeof prisma, "workspaceMember" | "workflowRole" | "projectMember">;

type MembroComFuncao = NonNullable<Awaited<ReturnType<typeof findMembroDoEspaco>>>;

export const findMembroDoEspaco = (workspaceId: string, userId: string, db: Db = prisma) =>
  db.workspaceMember.findFirst({ where: { workspaceId, memberId: userId, deletedAt: null }, include: MEMBRO_INCLUDE });

/** Same format as the member listing, plus the configurable role (permissions v2). */
export function serializeMembroDoEspaco(m: MembroComFuncao) {
  return {
    id: m.id,
    member: {
      id: m.member.id,
      email: m.member.email,
      display_name: m.member.displayName,
      avatar: m.member.avatar ?? "",
      avatar_url: m.member.avatarUrl ?? null,
      first_name: m.member.firstName,
      last_name: m.member.lastName,
      is_bot: false,
    },
    role: m.role,
    workflow_role: m.workflowRole,
    is_active: m.isActive,
    created_at: m.createdAt.toISOString(),
  };
}

/**
 * Saves the level and the role that goes with the level, in the workspace and the systems.
 * What rules the board is the role of the project link: without propagating, the screen
 * showed "IT" and transitions followed the old role.
 */
export async function updateFuncaoDoMembro(workspaceId: string, userId: string, role: number) {
  return prisma.$transaction(async (tx) => {
    const funcao = await tx.workflowRole.findFirst({ where: { workspaceId, level: role, deletedAt: null } });
    await tx.workspaceMember.updateMany({
      where: { workspaceId, memberId: userId, deletedAt: null },
      data: { role, workflowRoleId: funcao?.id ?? null },
    });
    await syncFuncaoNosProjetos(tx as any, workspaceId, userId, role);
    return findMembroDoEspaco(workspaceId, userId, tx);
  });
}

export const removeMembroDoEspaco = (workspaceId: string, userId: string) =>
  prisma.workspaceMember.updateMany({
    where: { workspaceId, memberId: userId, deletedAt: null },
    data: { isActive: false, deletedAt: new Date() },
  });
