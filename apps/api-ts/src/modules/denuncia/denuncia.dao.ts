/**
 * Internal report DAO: data access only. The list is ordered by day and
 * by id (v4, random): nothing that reveals the write order within the day.
 */
import prisma from "@db";
import type { Prisma } from "@prisma/client";

export type DenunciaRow = Prisma.DenunciaGetPayload<object>;

export const denunciaDao = {
  create: (data: Prisma.DenunciaUncheckedCreateInput) => prisma.denuncia.create({ data }),

  findMany: (workspaceId: string, skip: number, take: number) =>
    prisma.denuncia.findMany({
      where: { workspaceId },
      skip,
      take,
      orderBy: [{ reportedOn: "desc" }, { id: "asc" }],
    }),

  count: (workspaceId: string) => prisma.denuncia.count({ where: { workspaceId } }),

  findUsuarios: (ids: string[]) =>
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }),
};

export type DenunciaDao = typeof denunciaDao;
