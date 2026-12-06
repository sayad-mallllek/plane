/**
 * Every active workspace member takes part in all systems, as in the legacy:
 * nobody on the team was stuck to one system, and what each one can DO comes from the
 * Roles matrix. Owner's request on 11/16/2026, after the import
 * left the main ARH developer without access to their own system.
 *
 * The link is stored in `project_members` (not virtual) because the bell
 * notices read that table: the system's Quality and the department that owns the stage.
 *
 * Idempotent. Only CREATES what is missing: a deactivated link stays deactivated,
 * so that removing someone from a system through the screen is not undone on its own.
 */
import prisma from "@db";

type Membro = { memberId: string; role: number; workflowRoleId: string | null };
type Vinculo = { projectId: string; memberId: string };

const buildChave = (projectId: string, memberId: string) => `${projectId}:${memberId}`;

/** The missing links: each member in each system, with their level and role in the workspace. */
export const buildVinculosQueFaltam = (
  workspaceId: string,
  membros: Membro[],
  sistemaIds: string[],
  existentes: Vinculo[]
) => {
  const jaGravados = new Set(existentes.map((v) => buildChave(v.projectId, v.memberId)));
  return sistemaIds.flatMap((projectId) =>
    membros
      .filter((membro) => !jaGravados.has(buildChave(projectId, membro.memberId)))
      .map((membro) => ({
        projectId,
        workspaceId,
        memberId: membro.memberId,
        role: membro.role,
        workflowRoleId: membro.workflowRoleId,
        isActive: true,
      }))
  );
};

const findMembrosAtivos = (workspaceId: string) =>
  prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      isActive: true,
      deletedAt: null,
      member: { isActive: true, deletedAt: null, isBotUser: false },
    },
    select: { memberId: true, role: true, workflowRoleId: true },
  });

const findSistemaIds = async (workspaceId: string) =>
  (await prisma.project.findMany({ where: { workspaceId, deletedAt: null }, select: { id: true } })).map((p) => p.id);

/** Every live link, active or not: a deactivated one is not recreated. */
const findVinculosExistentes = (workspaceId: string) =>
  prisma.projectMember.findMany({
    where: { workspaceId, deletedAt: null },
    select: { projectId: true, memberId: true },
  });

const LOTE = 500;

/** Writes what is missing and returns how many links were created. */
export async function syncParticipacaoEmTodoSistema(workspaceId: string): Promise<number> {
  const [membros, sistemaIds, existentes] = await Promise.all([
    findMembrosAtivos(workspaceId),
    findSistemaIds(workspaceId),
    findVinculosExistentes(workspaceId),
  ]);
  const faltam = buildVinculosQueFaltam(workspaceId, membros, sistemaIds, existentes);
  const lotes = Array.from({ length: Math.ceil(faltam.length / LOTE) }, (_, i) =>
    faltam.slice(i * LOTE, (i + 1) * LOTE)
  );
  const criados = await Promise.all(
    lotes.map((data) => prisma.projectMember.createMany({ data, skipDuplicates: true }))
  );
  return criados.reduce((total, lote) => total + lote.count, 0);
}
