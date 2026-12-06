/**
 * The columns of the "All tickets" board grouped by stage
 * (`group_by=state__name`, 11/23/2026). Each system has its own id for the same
 * stage ("Em Desenvolvimento"), so the column is the NAME and gathers the ids of
 * all systems. The order is that of the stages (lowest `sequence` of each name),
 * which puts Triage first.
 */
import prisma from "@db";

export const findEtapasDoQuadro = async (projectIds: string[]): Promise<Map<string, string[]>> => {
  const estados = await prisma.state.findMany({
    where: { projectId: { in: projectIds }, deletedAt: null },
    select: { id: true, name: true, sequence: true },
    orderBy: [{ sequence: "asc" }, { name: "asc" }],
  });
  return estados.reduce((etapas, estado) => {
    etapas.set(estado.name, [...(etapas.get(estado.name) ?? []), estado.id]);
    return etapas;
  }, new Map<string, string[]>());
};
