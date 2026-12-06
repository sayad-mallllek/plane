/**
 * Ticket completion date (`issues.completed_at`).
 *
 * The database WRITES it: the trigger `issues_sync_completed_at` (migration
 * 20260923090000_data_de_conclusao) fills the date when the ticket enters a
 * stage of the `completed` group and clears it when it leaves, by any path (PATCH,
 * bulk edit, triage, request, creation, draft, import). Same
 * rule as the original Plane (`Issue._sync_completed_at`): cancelled is not
 * completion. A date given in the write itself (SAC importer) is kept.
 *
 * This module only exposes the backfill.
 */
import prisma from "@db";

/**
 * Fixes the tickets written before the trigger. Idempotent: the second call
 * returns 0. Runs in the migration and is available in scripts/backfill-completed-at.ts.
 *
 *  - completed without a date: the last entry into the current stage from the history; without
 *    history (old bulk edits did not record it), the `updated_at`;
 *  - outside the completed group with a date: cleared (reopened before the trigger).
 */
export async function backfillDatasDeConclusao(): Promise<number> {
  const [linha] = await prisma.$queryRaw<{ acertados: number }[]>`SELECT backfill_issue_completed_at() AS acertados`;
  return Number(linha?.acertados ?? 0);
}
