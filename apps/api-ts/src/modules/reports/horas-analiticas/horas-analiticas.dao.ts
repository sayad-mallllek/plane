/** DAO of analytic hours: the time entries matching the filter, with each one's ticket. */
import prisma from "@db";
import type { Prisma } from "@prisma/client";

/** Row cap: the report is for reading and printing, not bulk export. */
export const LIMITE_DE_LANCAMENTOS = 5000;

export async function findLancamentos(where: Prisma.IssueTimeLogWhereInput) {
  return prisma.issueTimeLog.findMany({
    where,
    select: {
      id: true,
      memberId: true,
      durationMinutes: true,
      loggedDate: true,
      description: true,
      issue: {
        select: {
          id: true,
          name: true,
          sequenceId: true,
          ticketSequence: true,
          ticketYear: true,
          project: { select: { name: true, identifier: true } },
        },
      },
    },
    orderBy: { loggedDate: "asc" },
    take: LIMITE_DE_LANCAMENTOS,
  });
}
