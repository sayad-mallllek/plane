/**
 * The system chosen in the modal, only to prioritize its pages in the
 * Quality wiki. No link required: Service almost never takes part in a
 * system and picks any one in the workspace.
 */
import prisma from "@db";
import type { SistemaDaBusca } from "@modules/wiki-sugestoes/wiki-sugestoes.rules";

export const findSistemaDaBusca = (workspaceId: string, projectId: string): Promise<SistemaDaBusca | null> =>
  prisma.project.findFirst({
    where: { id: projectId, workspaceId, deletedAt: null },
    select: { identifier: true, name: true },
  });
