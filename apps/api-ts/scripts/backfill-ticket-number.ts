/**
 * Numbers the tickets left without an annual number ("12-2026").
 *
 * The migration 20260922120000_numero_anual_e_nao_lido already does this once, and the
 * `issues` trigger numbers everything that comes in afterwards. This script is for the case
 * of a load done with the trigger off (or a partial restore).
 * Idempotent: with no pending ticket, it does nothing.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/backfill-ticket-number.ts
 */
import prisma from "@db";
import { backfillNumerosDosChamados } from "@utils/numero-do-chamado";

const numerados = await backfillNumerosDosChamados();
console.log(`[backfill-ticket-number] ${numerados} ticket(s) numbered.`);
await prisma.$disconnect();
