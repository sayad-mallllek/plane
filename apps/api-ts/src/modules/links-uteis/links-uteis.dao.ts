/**
 * DAO of Useful links: data access only. Every rule about which card appears
 * lives in `links-uteis.ts`.
 */
import prisma from "@db";

/** Workspace systems, in the order the screen offers them. */
export const findSistemasDoEspaco = (workspaceId: string) =>
  prisma.project.findMany({
    where: { workspaceId, deletedAt: null, archivedAt: null },
    select: { identifier: true, name: true },
    orderBy: { name: "asc" },
  });
