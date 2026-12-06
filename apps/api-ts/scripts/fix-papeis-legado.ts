/**
 * Fix of the roles of already migrated service desk databases (permissions v2).
 *
 * 1. Memberships with level 10, which does not exist in the role model
 *    (20/18/15/12/8/6/5): the workspace becomes Service; a system link gets the
 *    highest valid level the person already has in the other systems (or the workspace one).
 *    Rule in `fixNiveisLegado` (src/utils/papel-do-setor.ts).
 * 2. With REATIVAR_CAMPO=true, reads the service desk and reactivates representative, consultant and
 *    technician, which the old importer left INACTIVE: technician as
 *    Service, representative and consultant as Viewer. Only whoever is
 *    active in the service desk (usu_ativo=1 and not "congelado").
 *
 * Idempotent: running again changes nothing.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/fix-papeis-legado.ts
 *
 * Variables:
 *   WORKSPACE_SLUG=quality   workspace to fix
 *   DRY_RUN=true             only reports, does not write
 *   REATIVAR_CAMPO=true      step 2 (needs MySQL: MYSQL_HOST, MYSQL_PORT,
 *                            MYSQL_USER, MYSQL_PASS, MYSQL_DB, like migrate-sac)
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { NIVEL_INVALIDO_LEGADO, fixNiveisLegado, isSetorDeCampo, resolveNivelDoSetor } from "@utils/papel-do-setor";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const DRY_RUN = process.env.DRY_RUN === "true";
const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";

const log = (msg: string) => console.log(`[fix-papeis-legado] ${msg}`);

async function reportNiveisInvalidos(workspaceId: string) {
  const [ws, pm] = await Promise.all([
    prisma.workspaceMember.count({ where: { workspaceId, role: NIVEL_INVALIDO_LEGADO, deletedAt: null } }),
    prisma.projectMember.count({ where: { workspaceId, role: NIVEL_INVALIDO_LEGADO, deletedAt: null } }),
  ]);
  log(`level ${NIVEL_INVALIDO_LEGADO}: ${ws} in the workspace, ${pm} in systems`);
}

type UsuarioSac = { usuarios_id: number; usuarios_setor: string; usu_ativo: number; usuarios_situacao: string | null };

async function readUsuariosDeCampo(): Promise<UsuarioSac[]> {
  const mysql2 = await import("mysql2/promise");
  const conn = await mysql2.createConnection({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASS,
    database: process.env.MYSQL_DB,
  });
  const [linhas] = await conn.query<any[]>(
    "SELECT usuarios_id, usuarios_setor, usu_ativo, usuarios_situacao FROM usuarios WHERE usu_ativo = 1"
  );
  await conn.end();
  return (linhas as UsuarioSac[]).filter(
    (u) =>
      isSetorDeCampo(u.usuarios_setor) &&
      String(u.usuarios_situacao ?? "")
        .toLowerCase()
        .trim() !== "congelado"
  );
}

async function reactivateCampo(workspaceId: string) {
  const usuarios = await readUsuariosDeCampo();
  log(`${usuarios.length} field account(s) active in the service desk`);
  let reativadas = 0;
  for (const u of usuarios) {
    const user = await prisma.user.findFirst({ where: { username: `sac_${u.usuarios_id}` } });
    if (!user) continue;
    const nivel = resolveNivelDoSetor(u.usuarios_setor);
    const funcao = await prisma.workflowRole.findFirst({ where: { workspaceId, level: nivel, deletedAt: null } });
    if (DRY_RUN) {
      log(`would reactivate ${user.email} (${u.usuarios_setor}) with level ${nivel}`);
      continue;
    }
    await prisma.user.update({ where: { id: user.id }, data: { isActive: true } });
    const vinculo = { role: nivel, isActive: true, workflowRoleId: funcao?.id ?? null };
    const existente = await prisma.workspaceMember.findFirst({
      where: { workspaceId, memberId: user.id, deletedAt: null },
    });
    await (existente
      ? prisma.workspaceMember.update({ where: { id: existente.id }, data: vinculo })
      : prisma.workspaceMember.create({ data: { workspaceId, memberId: user.id, ...vinculo } }));
    await prisma.projectMember.updateMany({
      where: { workspaceId, memberId: user.id, deletedAt: null },
      data: vinculo,
    });
    reativadas++;
  }
  log(`${reativadas} field account(s) reactivated`);
}

async function main() {
  const ws = await prisma.workspace.findFirst({ where: { slug: WORKSPACE_SLUG, deletedAt: null } });
  if (!ws) throw new Error(`Workspace '${WORKSPACE_SLUG}' not found.`);
  log(`workspace ${ws.slug}${DRY_RUN ? " (DRY_RUN)" : ""}`);
  await reportNiveisInvalidos(ws.id);
  if (!DRY_RUN) {
    const r = await fixNiveisLegado(prisma, ws.id);
    log(`fixed: ${r.workspaceMembers} in the workspace, ${r.projectMembers} in systems`);
  }
  if (process.env.REATIVAR_CAMPO === "true") await reactivateCampo(ws.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
