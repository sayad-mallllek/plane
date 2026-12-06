/**
 * Trims system membership by the service desk link.
 *
 * The import put the WHOLE team in ALL systems, so a
 * developer opens the sidebar with 112 items of which they work on two. The
 * service desk has this trim in `responsavel_sistema` (responsavel_id × sistema_id),
 * and that is what now applies.
 *
 * Trims only the execution roles (today, IT): Project Manager and
 * Administrator keep seeing everything, because following the whole is part of
 * their job. Quality and Service also keep everything — they triage what
 * arrives from any system.
 *
 * Two legacy traps that this script handles:
 *
 *   1. **the same person has several `usuarios_id`**, with different departments
 *      (leandro@ is 216 in "IT" and 1261 in "project management"). The email is
 *      unique in Avião, so the links are summed BY EMAIL — using only the migrated
 *      id would leave people with zero systems;
 *   2. **whoever has no link stays as is.** Restricting someone to an
 *      empty list is worse than the problem: the person opens the system and sees
 *      nothing. These cases show up in the report to be resolved in the record.
 *
 * Idempotent: can run as many times as you want.
 *
 * Usage:
 *   DATABASE_URL=... bun run scripts/vincular-usuarios-sistemas.ts
 *   DRY_RUN=true ...   → only reports, does not write
 */
import {PrismaPg} from "@prisma/adapter-pg";
import {PrismaClient} from "@prisma/client";
import {Pool as PgPool} from "pg";

/**
 * Credentials come only from the environment — docker-compose already injects `MYSQL_*` into
 * `sac-migrator`. Repeating the password here would be one more copy of it in the repository
 * with no gain.
 */
const exigir = (nome: string): string => {
  const valor = process.env[nome];
  if (!valor) {
    console.error(`[vinculos] ❌  Missing variable ${nome}. Run through the sac-migrator service or provide MYSQL_HOST/USER/PASS/DB.`);
    process.exit(1);
  }
  return valor;
};

const MYSQL_CONFIG = {
  host: exigir("MYSQL_HOST"),
  port: Number(process.env.MYSQL_PORT ?? 3306),
  user: exigir("MYSQL_USER"),
  password: exigir("MYSQL_PASS"),
  database: exigir("MYSQL_DB"),
  ssl: false as const,
};

const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const DRY_RUN = process.env.DRY_RUN === "true";

/** Levels whose access is trimmed by the link. The others keep seeing everything. */
/**
 * Add to the service desk link the systems where the person demonstrably works.
 *
 * `responsavel_sistema` describes IT well, but is shallow for Quality: bruna@
 * shows up with ONE system and has 3,923 tickets assigned across 47; fabiane@ has
 * no link at all and worked on 50. Trimming only by the table would blind the department.
 * With this option the trim removes what the person never touched and keeps everything they
 * touched.
 */
const INCLUIR_HISTORICO = process.env.INCLUIR_HISTORICO === "true";

const NIVEIS_RECORTADOS = (process.env.NIVEIS_RECORTADOS ?? "12")
  .split(",")
  .map((n) => Number(n.trim()))
  .filter(Number.isFinite);

const pool = new PgPool({connectionString: process.env.DATABASE_URL});
const prisma = new PrismaClient({adapter: new PrismaPg(pool)});

const log = (msg: string) => console.log(`[vinculos] ${msg}`);

async function main() {
  log(`Trimming levels: ${NIVEIS_RECORTADOS.join(", ")}${DRY_RUN ? " (DRY RUN)" : ""}`);

  const workspace = await prisma.workspace.findFirst({where: {slug: WORKSPACE_SLUG, deletedAt: null}});
  if (!workspace) {
    log(`❌  Workspace '${WORKSPACE_SLUG}' not found.`);
    process.exit(1);
  }

  const mysql2 = await import("mysql2/promise");
  const conn = await mysql2.createConnection({...MYSQL_CONFIG});

  // Links summed by email (see trap 1 in the header).
  const [linhas] = await conn.query<any[]>(`
    SELECT lower(trim(u.usuarios_email)) AS email, rs.sistema_id
    FROM responsavel_sistema rs
    JOIN usuarios u ON u.usuarios_id = rs.responsavel_id
    WHERE rs.ativo = 1 AND u.usuarios_email IS NOT NULL AND u.usuarios_email <> ''
  `);
  await conn.end();

  const sistemasPorEmail = new Map<string, Set<string>>();
  for (const {email, sistema_id} of linhas) {
    if (!sistemasPorEmail.has(email)) sistemasPorEmail.set(email, new Set());
    sistemasPorEmail.get(email)!.add(String(sistema_id));
  }
  log(`✅  ${linhas.length} links in the service desk, for ${sistemasPorEmail.size} emails`);

  const projetos = await prisma.project.findMany({
    where: {workspaceId: workspace.id, externalSource: "sac_migration", deletedAt: null},
    select: {id: true, externalId: true, name: true},
  });
  const projetoPorSistema = new Map(projetos.map((p) => [p.externalId ?? "", p.id]));
  log(`✅  ${projetos.length} systems in Avião`);

  const membros = await prisma.workspaceMember.findMany({
    where: {workspaceId: workspace.id, isActive: true, role: {in: NIVEIS_RECORTADOS}},
    include: {member: {select: {id: true, email: true, displayName: true}}},
  });
  log(`✅  ${membros.length} person(s) in the trimmed levels`);

  // Projects with a work trail: ticket assigned to or opened by the person.
  const historicoPorPessoa = new Map<string, Set<string>>();
  if (INCLUIR_HISTORICO) {
    const linhas = await prisma.$queryRaw<Array<{member_id: string; project_id: string}>>`
      SELECT ia.assignee_id AS member_id, i.project_id
      FROM issue_assignees ia JOIN issues i ON i.id = ia.issue_id
      WHERE ia.deleted_at IS NULL AND i.deleted_at IS NULL
      UNION
      SELECT i.created_by_id AS member_id, i.project_id
      FROM issues i WHERE i.created_by_id IS NOT NULL AND i.deleted_at IS NULL
    `;
    for (const {member_id, project_id} of linhas) {
      if (!historicoPorPessoa.has(member_id)) historicoPorPessoa.set(member_id, new Set());
      historicoPorPessoa.get(member_id)!.add(project_id);
    }
    log(`✅  Work history loaded for ${historicoPorPessoa.size} person(s)`);
  }

  const semVinculo: string[] = [];
  const recortados: Array<{email: string; fica: number; sai: number}> = [];

  for (const wm of membros) {
    const email = (wm.member.email ?? "").toLowerCase();
    const sistemas = sistemasPorEmail.get(email);
    const permitidos = [
      ...new Set([
        ...[...(sistemas ?? [])].map((s) => projetoPorSistema.get(s)).filter((id): id is string => !!id),
        ...(historicoPorPessoa.get(wm.memberId) ?? []),
      ]),
    ];

    if (permitidos.length === 0) {
      semVinculo.push(email);
      continue;
    }

    const atuais = await prisma.projectMember.findMany({
      where: {workspaceId: workspace.id, memberId: wm.memberId, deletedAt: null},
      select: {projectId: true},
    });
    const remover = atuais.map((a) => a.projectId).filter((id) => !permitidos.includes(id));
    if (remover.length === 0) continue;

    if (!DRY_RUN) {
      await prisma.projectMember.deleteMany({
        where: {workspaceId: workspace.id, memberId: wm.memberId, projectId: {in: remover}},
      });
    }
    recortados.push({email, fica: permitidos.length, sai: remover.length});
  }

  log("");
  log("═══════════════════════════════════════════════════");
  for (const r of recortados) log(`  ${r.email}: keeps ${r.fica} system(s), dropped ${r.sai}`);
  if (semVinculo.length) {
    log("");
    log(`  ⚠️  ${semVinculo.length} person(s) WITHOUT a link in the service desk keep seeing all systems:`);
    for (const e of semVinculo) log(`      ${e}`);
    log("      Register the link in the service desk or adjust in Settings → Systems → Members.");
  }
  log("═══════════════════════════════════════════════════");
  log(DRY_RUN ? "DRY RUN: nothing was written." : "Done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
