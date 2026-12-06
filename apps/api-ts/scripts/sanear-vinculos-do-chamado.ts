/**
 * Cleanup of duplicated labels/assignees of a ticket.
 *
 * Before the fix, each label change logically deleted ALL the rows
 * of the ticket and recreated the chosen ones, leaving residue in issue_labels: the
 * same label with one live row and one (or more) deleted. Since the unique key
 * is (issue_id, label_id, deleted_at), the next change tried to stamp both
 * with the same deleted_at and Postgres answered
 * {"detail":"Record already exists."} — the ticket got stuck for adding AND removing.
 * The same applies to issue_assignees (issue_id, assignee_id, deleted_at).
 *
 * This script leaves AT MOST ONE row per pair: it keeps the live one; if there is no
 * live one, it keeps the most recent deleted one. It only removes redundant rows — no
 * live link is lost.
 *
 * Idempotent: running again without duplicates does nothing.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/sanear-vinculos-do-chamado.ts
 *
 * Options (environment variables):
 *   DRY_RUN=true   - Only reports what would be removed, writes nothing
 */

import {PrismaPg} from "@prisma/adapter-pg";
import {PrismaClient} from "@prisma/client";
import {Pool} from "pg";

const pool = new Pool({connectionString: process.env.DATABASE_URL});
const prisma = new PrismaClient({adapter: new PrismaPg(pool)});

const DRY_RUN = process.env.DRY_RUN === "true";

const TABELAS = [
  {nome: "issue_labels", coluna: "label_id"},
  {nome: "issue_assignees", coluna: "assignee_id"},
] as const;

function log(msg: string) {
  console.log(`[sanear-vinculos] ${msg}`);
}

/**
 * Order of preference within the pair: the live row first; among deleted ones, the
 * most recent. From the second position on it is residue.
 */
function residuos(tabela: string, coluna: string) {
  return `
    SELECT id FROM (
      SELECT id, row_number() OVER (
        PARTITION BY issue_id, ${coluna}
        ORDER BY (deleted_at IS NULL) DESC, deleted_at DESC, created_at DESC, id
      ) AS posicao
      FROM ${tabela}
    ) ranqueadas WHERE posicao > 1`;
}

async function sanear(tabela: string, coluna: string) {
  const [{count}] = await prisma.$queryRawUnsafe<{count: bigint}[]>(
    `SELECT count(*)::bigint AS count FROM (${residuos(tabela, coluna)}) r`,
  );
  const [{chamados}] = await prisma.$queryRawUnsafe<{chamados: bigint}[]>(
    `SELECT count(DISTINCT issue_id)::bigint AS chamados FROM ${tabela}
     WHERE id IN (${residuos(tabela, coluna)})`,
  );

  log(`${tabela}: ${count} redundant row(s) in ${chamados} ticket(s)`);
  if (DRY_RUN || count === 0n) return Number(count);

  const removidas = await prisma.$executeRawUnsafe(
    `DELETE FROM ${tabela} WHERE id IN (${residuos(tabela, coluna)})`,
  );
  log(`${tabela}: ${removidas} row(s) removed`);
  return removidas;
}

async function main() {
  log(`Starting${DRY_RUN ? " (SIMULATION)" : ""}`);

  let total = 0;
  for (const {nome, coluna} of TABELAS) total += await sanear(nome, coluna);

  log(`Done. ${total} row(s) ${DRY_RUN ? "would be removed" : "removed"}.`);
  if (DRY_RUN) log("⚠️  SIMULATION — nothing was written");

  await prisma.$disconnect();
  await pool.end();
}

main().catch((e) => {
  console.error("Cleanup failed:", e);
  process.exit(1);
});
