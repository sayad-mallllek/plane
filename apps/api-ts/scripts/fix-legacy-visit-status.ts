/**
 * Fixes the status of the technical visits already migrated from the legacy service desk.
 *
 * The first version of `migrate-sac.ts` saved `visita_situacao === 1 ? 1 : 0`.
 * In Plane, 1 is "In Progress", so every visit completed in the service desk ended up in
 * progress. This script rereads the legacy MySQL and applies the mapping of
 * `@modules/technical-visit/legacy-visit-status` by the legacy id.
 *
 * Idempotent: it only updates a visit whose status is STILL what the old importer
 * saved. A visit already fixed, or changed on screen after the migration, stays as
 * is. Running twice changes nothing the second time.
 *
 * Canceled (`visita_status = 0`) were never imported by the old version; they
 * arrive through the fixed `migrate-sac.ts`. Here they are only fixed if they already exist.
 *
 * Usage (from apps/api-ts, so Bun reads the aliases from bunfig.toml):
 *   DATABASE_URL=postgresql://... \
 *   MYSQL_HOST=10.1.2.32 MYSQL_PORT=3306 MYSQL_USER=... MYSQL_PASS=... MYSQL_DB=quality_site_dev \
 *   WORKSPACE_SLUG=quality \
 *   bun run scripts/fix-legacy-visit-status.ts
 *
 * Options (env):
 *   DRY_RUN=true   - only counts what would be changed
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool as PgPool } from "pg";
import {
  planVisitStatusCorrections,
  type ILegacyVisita,
  type IVisitStatusCorrection,
} from "@modules/technical-visit/legacy-visit-status";

const MYSQL_CONFIG = {
  host: process.env.MYSQL_HOST ?? "10.1.2.32",
  port: Number(process.env.MYSQL_PORT ?? 3306),
  user: process.env.MYSQL_USER ?? "developer",
  password: process.env.MYSQL_PASS ?? "qualitydev",
  database: process.env.MYSQL_DB ?? "quality_site_dev",
  ssl: false as const,
};

const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const DRY_RUN = process.env.DRY_RUN === "true";

const pgPool = new PgPool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pgPool) });

const log = (msg: string) => console.log(msg);

const buildWhere = (workspaceId: string, correction: IVisitStatusCorrection) => ({
  workspaceId,
  deletedAt: null,
  legacyId: { in: correction.legacyIds },
  status: correction.from,
});

const readLegacyVisitas = async (): Promise<ILegacyVisita[]> => {
  const mysql2 = await import("mysql2/promise");
  // `as any`: the mysql2 ConnectionOptions overloads do not accept `ssl: false`
  // literal, although the driver accepts it (same pattern as migrate-sac.ts).
  const conn = await mysql2.createConnection({ ...MYSQL_CONFIG } as any);
  const [rows] = await conn.query<any[]>("SELECT visita_id, visita_situacao, visita_status FROM visita");
  await conn.end();
  return rows as ILegacyVisita[];
};

const applyCorrection = async (workspaceId: string, correction: IVisitStatusCorrection): Promise<number> => {
  const where = buildWhere(workspaceId, correction);
  if (DRY_RUN) return prisma.technicalVisit.count({ where });
  const { count } = await prisma.technicalVisit.updateMany({ where, data: { status: correction.to } });
  return count;
};

async function main() {
  log(`Visit status fix${DRY_RUN ? " (DRY RUN)" : ""}`);
  log(`MySQL: ${MYSQL_CONFIG.database}@${MYSQL_CONFIG.host}`);

  const workspace = await prisma.workspace.findFirst({ where: { slug: WORKSPACE_SLUG, deletedAt: null } });
  if (!workspace) throw new Error(`Workspace '${WORKSPACE_SLUG}' not found.`);

  const visitas = await readLegacyVisitas();
  log(`${visitas.length} visits read from the legacy`);

  const plano = planVisitStatusCorrections(visitas);
  let total = 0;
  for (const correction of plano) {
    const count = await applyCorrection(workspace.id, correction);
    total += count;
    log(`  ${correction.from} -> ${correction.to}: ${count} of ${correction.legacyIds.length} candidates`);
  }
  log(`${DRY_RUN ? "Would be changed" : "Changed"}: ${total}`);
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pgPool.end();
  });
