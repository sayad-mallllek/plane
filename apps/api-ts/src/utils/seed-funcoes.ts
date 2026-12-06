import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";

/**
 * Writes (or syncs) the system roles in every workspace.
 *
 * Runs on API boot. Without it the roles only existed where someone ran
 * `scripts/seed.ts`: a workspace created later had no stored role, the Roles
 * screen opened empty and a new catalog action never reached existing ones.
 * It is idempotent; admin edits survive (see `mergeNewActions`).
 */
export async function seedWorkflowRolesForAllWorkspaces(): Promise<number> {
  const espacos = await prisma.workspace.findMany({ where: { deletedAt: null }, select: { id: true } });
  for (const ws of espacos) await seedWorkflowRoles(prisma, ws.id);
  return espacos.length;
}
