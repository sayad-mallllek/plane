// Legacy service desk department → role of the new permissions model.
//
// The importer (`scripts/migrate-sac.ts`, outside git because it belongs to the deployment)
// uses these rules; `scripts/fix-papeis-legado.ts` fixes databases already migrated.
// Kept here, versioned and tested, so the rule exists in one place only.
//
// No `@db`: it receives the client, like `seedWorkflowRoles`, to run in a script.
import { DEFAULT_ROLES, type SystemRoleKey } from "@utils/permissions";

/**
 * The old importer stored 10 as "member" for finance, sales and the
 * user-system links. There is no level-10 role: the person fell into
 * Quality (8) through the rounding of `defaultRoleForLevel`.
 */
export const NIVEL_INVALIDO_LEGADO = 10;

const levelOf = (key: SystemRoleKey): number => DEFAULT_ROLES.find((r) => r.key === key)!.level;

const normalize = (setor: string | null | undefined): string =>
  (setor ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

/**
 * Field department: representative, consultant and technician. In the legacy system they saw tickets,
 * chat and (technician) visits, but stayed out of the list of internal departments and
 * came in INACTIVE. "Suporte Técnico" is not field: it is the technical contacts of the
 * city halls (205 accounts from gmail, hotmail, terra, bol).
 */
export function isSetorDeCampo(setor: string | null | undefined): boolean {
  const s = normalize(setor);
  if (s.includes("suporte")) return false;
  return ["representante", "consultor", "tecnico"].some((campo) => s.includes(campo));
}

const SETORES_INTERNOS = [
  "ti",
  "tecnologia",
  "t.i",
  "gestao de qualidade",
  "qualidade",
  "atendimento",
  "gestao de projetos",
  "projetos",
  "diretoria",
  "administracao",
  "financeiro",
  "comercial",
  "suporte",
];

/**
 * Who from the migration comes in ACTIVE. Internal staff needs the corporate email (the
 * department label alone let the city halls' contacts in). Field departments
 * come in with whatever email they have: representatives and consultants usually have their own
 * email, and they get the most restricted role (see `resolveNivelDoSetor`).
 */
export function isContaDaCasa(
  setor: string | null | undefined,
  email: string | null | undefined,
  dominio: string
): boolean {
  if (isSetorDeCampo(setor)) return true;
  const dominioOk = (email ?? "").toLowerCase().trim().endsWith(dominio.toLowerCase());
  const s = normalize(setor);
  return dominioOk && SETORES_INTERNOS.some((i) => s.includes(i));
}

type RegraDeSetor = { match: (s: string) => boolean; papel: SystemRoleKey };

const has =
  (...termos: string[]) =>
  (s: string) =>
    termos.some((t) => s.includes(t));

// Order matters: field before IT ("tecnico" is not IT), management before
// quality ("gestao de qualidade" is Quality, "gestao de projetos" is Manager).
const REGRAS: RegraDeSetor[] = [
  // Technician does visits: Support is the most restricted role that records
  // visits, opens requests and handles the chat.
  { match: (s) => isSetorDeCampo(s) && s.includes("tecnico"), papel: "atendimento" },
  // Representative and consultant only follow the tickets. PENDING: restrict
  // to each one's entities (the legacy system filtered by portfolio).
  { match: isSetorDeCampo, papel: "guest" },
  { match: has("gestao de proj", "projetos", "gestor"), papel: "gestor_projeto" },
  { match: has("qualidade", "quality"), papel: "qualidade" },
  { match: (s) => s === "ti" || has("tecnologia", "t.i", "informacao")(s) || /\bti\b/.test(s), papel: "ti" },
  { match: has("atendimento", "suporte", "support", "service"), papel: "atendimento" },
  { match: has("diretoria", "administra", "gerencia"), papel: "gestor_projeto" },
];

/**
 * Level (role) of an account by the SAC department. A department with no rule (finance,
 * sales, HR…) becomes Support: opens requests, comments and handles, without creating
 * or moving tickets. It was 10, which does not exist.
 */
export function resolveNivelDoSetor(setor: string | null | undefined): number {
  const s = normalize(setor);
  const regra = REGRAS.find((r) => r.match(s));
  return levelOf(regra?.papel ?? "atendimento");
}

type Db = {
  workflowRole: { findFirst: (args: any) => Promise<any> };
  workspaceMember: { findMany: (args: any) => Promise<any[]>; update: (args: any) => Promise<any> };
  projectMember: { findMany: (args: any) => Promise<any[]>; update: (args: any) => Promise<any> };
};

/**
 * Fixes memberships stored with level 10 (nonexistent) in an already migrated database.
 *
 * Workspace: 10 becomes Support (it was the "member" of finance/sales).
 * System: the link 10 was created by the importer's "user x system" step
 * for ANY department, so the person gets the highest valid level they already have in the
 * other systems (that is how a Manager, limited to 15 in the workspace, recovers 18);
 * with none, the workspace level. The role (`workflowRoleId`) follows the level.
 * Idempotent: only touches what is still at 10.
 */
export async function fixNiveisLegado(
  db: Db,
  workspaceId: string
): Promise<{ workspaceMembers: number; projectMembers: number }> {
  const funcaoDoNivel = async (level: number) =>
    (await db.workflowRole.findFirst({ where: { workspaceId, level, deletedAt: null } }))?.id ?? null;

  const espaco = await db.workspaceMember.findMany({
    where: { workspaceId, role: NIVEL_INVALIDO_LEGADO, deletedAt: null },
  });
  const nivelAtendimento = levelOf("atendimento");
  for (const m of espaco) {
    await db.workspaceMember.update({
      where: { id: m.id },
      data: { role: nivelAtendimento, workflowRoleId: await funcaoDoNivel(nivelAtendimento) },
    });
  }

  const sistemas = await db.projectMember.findMany({
    where: { workspaceId, role: NIVEL_INVALIDO_LEGADO, deletedAt: null },
  });
  for (const pm of sistemas) {
    const nivel = await resolveNivelDoVinculo(db, workspaceId, pm.memberId);
    await db.projectMember.update({
      where: { id: pm.id },
      data: { role: nivel, workflowRoleId: await funcaoDoNivel(nivel) },
    });
  }
  return { workspaceMembers: espaco.length, projectMembers: sistemas.length };
}

async function resolveNivelDoVinculo(db: Db, workspaceId: string, memberId: string): Promise<number> {
  const outros = await db.projectMember.findMany({
    where: { workspaceId, memberId, deletedAt: null, role: { not: NIVEL_INVALIDO_LEGADO } },
    select: { role: true },
  });
  const maior = Math.max(0, ...outros.map((o) => o.role));
  if (maior > 0) return maior;
  const [doEspaco] = await db.workspaceMember.findMany({
    where: { workspaceId, memberId, deletedAt: null },
    select: { role: true },
  });
  return doEspaco?.role ?? levelOf("atendimento");
}
