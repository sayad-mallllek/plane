import prisma from "@db";

export async function getWorkspaceOrFail(slug: string) {
  const ws = await prisma.workspace.findFirst({where: {slug, deletedAt: null}});
  if (!ws) throw {status: 404, message: "Workspace not found."};
  return ws;
}

export async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  return !!(await prisma.workspaceMember.findFirst({
    where: {workspaceId, memberId: userId, isActive: true, deletedAt: null},
  }));
}

export async function requireWorkspaceMember(workspaceId: string, userId: string) {
  const m = await prisma.workspaceMember.findFirst({
    where: {workspaceId, memberId: userId, isActive: true, deletedAt: null},
  });
  if (!m) throw {status: 403, message: "You do not have permission to perform this action."};
  return m;
}

/**
 * Projects the user is an active member of in the workspace. It is the visibility
 * cut for the workspace ticket list: whoever takes part in the project sees
 * all of its tickets, and only its tickets.
 */
export async function findMemberProjectIds(workspaceId: string, userId: string): Promise<string[]> {
  if (await isParticipanteDeTodoSistemaNoEspaco(workspaceId, userId)) {
    const projetos = await prisma.project.findMany({where: {workspaceId, deletedAt: null}, select: {id: true}});
    return projetos.map((p) => p.id);
  }
  const membros = await prisma.projectMember.findMany({
    where: {workspaceId, memberId: userId, isActive: true, deletedAt: null},
    select: {projectId: true},
  });
  return membros.map((m) => m.projectId);
}

/** The workspace link of someone who takes part in every system, or null for someone who depends on `project_members`. */
export async function findParticipanteDeTodoSistema(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findFirst({
    // permissao-estrutural: whoever takes part in every system (isParticipanteDeTodoSistema).
    where: {workspaceId, memberId: userId, role: {gte: NIVEL_QUE_PARTICIPA_DE_TODO_SISTEMA}, isActive: true, deletedAt: null},
    select: {memberId: true, role: true, workflowRoleId: true},
  });
}

const isParticipanteDeTodoSistemaNoEspaco = async (workspaceId: string, userId: string) =>
  (await findParticipanteDeTodoSistema(workspaceId, userId)) !== null;

// There is no level guard here: "can do X" is `requireWorkspaceAction` /
// `requireProjectAction` (utils/permission-checks.ts), via the action matrix.

/**
 * Who takes part in every system without needing a link in `project_members`:
 * admin (20) and Project Manager (18). The rule is ONE, used by the project
 * guard, the systems list and `members/me`. Someone who became a manager without
 * a link could not accept or reject a ticket in any system.
 */
// permissao-estrutural: participation in systems, not an action check.
export const NIVEL_QUE_PARTICIPA_DE_TODO_SISTEMA = 18;

export const isParticipanteDeTodoSistema = (role: number): boolean => role >= NIVEL_QUE_PARTICIPA_DE_TODO_SISTEMA;

const PREFIXO_DO_VINCULO_SINTETICO: Record<number, string> = {20: "ws-admin", 18: "ws-gestor"};

/** In-memory link, at the workspace level and role, for someone who takes part in every system. */
const buildVinculoSintetico = (
  projectId: string,
  workspaceId: string,
  participante: {memberId: string; role: number; workflowRoleId: string | null},
) =>
  ({
    id: `${PREFIXO_DO_VINCULO_SINTETICO[participante.role] ?? "ws-participante"}-${participante.memberId}`,
    projectId,
    workspaceId,
    memberId: participante.memberId,
    role: participante.role,
    workflowRoleId: participante.workflowRoleId,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    sortOrder: null as any,
  }) as any;

export async function getProjectOrFail(workspaceId: string, projectId: string, userId: string, options?: {allowInstanceAdmin?: boolean}) {
  const project = await prisma.project.findFirst({
    where: {id: projectId, workspaceId, deletedAt: null},
  });
  if (!project) throw {status: 404, message: "Project not found."};

  let member = await prisma.projectMember.findFirst({
    where: {projectId, memberId: userId, isActive: true, deletedAt: null},
  });

  // Admin and Project Manager take part in every system, even without a stored
  // link. It also applies when a lower-level link exists (migrations that
  // put the admin in the systems as 15): without raising it, the person got 403 on
  // a role action, such as the stage transition, in their own system.
  const participante = await findParticipanteDeTodoSistema(workspaceId, userId);
  if (participante) {
    member = member
      ? // The role comes along with the level: keeping the association's `workflowRoleId`
        // made resolveRole return the low role stored there (it takes
        // priority over the level), and the admin got 403 in their own system.
        ({...member, role: Math.max(member.role, participante.role), workflowRoleId: participante.workflowRoleId ?? null} as any)
      : buildVinculoSintetico(projectId, workspaceId, participante);
  }

  if (!member && options?.allowInstanceAdmin) {
    const instanceAdmin = await prisma.user.findFirst({
      where: {id: userId, isActive: true, deletedAt: null, isInstanceAdmin: true},
      select: {id: true},
    });
    if (instanceAdmin) {
      member = {
        id: `instance-admin-${userId}`,
        projectId,
        workspaceId,
        memberId: userId,
        role: 20,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
        sortOrder: null as any,
      } as any;
    }
  }

  if (!member) throw {status: 403, message: "You are not a member of this project."};

  return {project, member};
}
