/**
 * Fixes `issues.completed_at` of tickets saved before the trigger
 * `issues_sync_completed_at` (or in a load done with it off).
 *
 * The migration 20260923090000_data_de_conclusao already runs this once.
 * Idempotent: with no pending ticket, it does nothing.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/backfill-completed-at.ts
 */
import prisma from "@db";
import { backfillDatasDeConclusao } from "@utils/data-de-conclusao";

const acertados = await backfillDatasDeConclusao();
console.log(`[backfill-completed-at] ${acertados} ticket(s) fixed.`);
await prisma.$disconnect();
