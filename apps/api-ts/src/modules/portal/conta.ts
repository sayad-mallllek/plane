/**
 * The portal account: who the customer is, what they can see and how they sign in.
 *
 * The account belongs TO THE PORTAL: it is not a Plane user and not an entity Assignee.
 * The reason is product-driven: whoever opens a request through the portal must not become a member
 * of the workspace (seat, permission, showing up in an assignee selector) and must not
 * inherit the contact record, which serves another purpose. The link to the
 * entity lives in a field, not in a shared identity.
 *
 * Access is granted, never assumed: without a row in `portal_account_projects` the
 * account cannot open a request for any project.
 */

import prisma from "@db";
import { isSessionRevoked } from "@utils/session-rules";

/** Same cost as the Plane login (`modules/auth`): a weak password is not an option. */
const BCRYPT = { algorithm: "bcrypt", cost: 12 } as const;

export type ContaDoPortal = {
  id: string;
  workspaceId: string;
  email: string;
  name: string;
  entityId: string | null;
  /** Session version: changing the password invalidates earlier badges. */
  tokenUpdatedAt: Date | null;
};

const CAMPOS = {
  id: true,
  workspaceId: true,
  email: true,
  name: true,
  entityId: true,
  tokenUpdatedAt: true,
} as const;

export function normalizeEmail(email: unknown): string {
  return String(email ?? "")
    .toLowerCase()
    .trim();
}

export function hashSenha(senha: string): Promise<string> {
  return Bun.password.hash(senha, BCRYPT);
}

/**
 * The workspace by slug: the portal is always opened with `?workspace=`.
 * `null` when it does not exist: the portal does not say which of the two was wrong.
 */
export async function espacoPeloSlug(slug: string): Promise<{ id: string; name: string } | null> {
  const ws = await prisma.workspace.findFirst({
    where: { slug: String(slug ?? "").trim(), deletedAt: null },
    select: { id: true, name: true },
  });
  return ws ?? null;
}

/**
 * Do the email and password match? `null` for a nonexistent, deactivated or deleted account
 * or a wrong password: the screen shows the same sentence for all four cases, because
 * saying "that email exists" already tells too much to someone trying to guess.
 */
export async function authenticate(workspaceId: string, email: unknown, senha: unknown): Promise<ContaDoPortal | null> {
  const conta = await prisma.portalAccount.findFirst({
    where: { workspaceId, email: normalizeEmail(email), isActive: true, deletedAt: null },
  });
  if (!conta) return null;
  if (typeof senha !== "string" || !senha) return null;
  if (!(await Bun.password.verify(senha, conta.password))) return null;

  await prisma.portalAccount.update({ where: { id: conta.id }, data: { lastLoginAt: new Date() } });
  return {
    id: conta.id,
    workspaceId: conta.workspaceId,
    email: conta.email,
    name: conta.name,
    entityId: conta.entityId,
    tokenUpdatedAt: conta.tokenUpdatedAt,
  };
}

/**
 * The account behind the badge, revalidated on every request: deactivating an account or
 * changing the password must take effect now, not only when the seven-day token expires.
 */
export async function contaAtiva(contaId: string, workspaceId: string, versao: unknown): Promise<ContaDoPortal | null> {
  const conta = await prisma.portalAccount.findFirst({
    where: { id: contaId, workspaceId, isActive: true, deletedAt: null },
    select: CAMPOS,
  });
  if (!conta || isSessionRevoked(versao, conta.tokenUpdatedAt)) return null;
  return conta;
}

/** The systems the account can see, in alphabetical order. */
export async function sistemasDaConta(conta: ContaDoPortal) {
  const vinculos = await prisma.portalAccountProject.findMany({
    where: { accountId: conta.id, project: { deletedAt: null } },
    select: { project: { select: { id: true, name: true, identifier: true } } },
  });
  return vinculos.map((v) => v.project).toSorted((a, b) => a.name.localeCompare(b.name, "en-US"));
}

/**
 * Does an id from outside have a UUID format?
 *
 * The portal is a public route: the body's `sistema_id` and the URL's `:id` are
 * typed in by whoever's browser. Handed raw to Prisma, a value
 * like "ALMOXA" blows up with `invalid input syntax for type uuid`: a 500 for the client and
 * a driver stack in the log, which also reveals the column format. Filtering here,
 * a malformed id follows the SAME path as a nonexistent id, which is what it is.
 */
export function isUuid(valor: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor);
}

/** The requested project, if the account has access to it. */
export async function sistemaLiberado(conta: ContaDoPortal, projectId: string) {
  if (!isUuid(projectId)) return null;
  const vinculo = await prisma.portalAccountProject.findFirst({
    where: { accountId: conta.id, projectId, project: { deletedAt: null } },
    select: { project: { select: { id: true, name: true, identifier: true, workspaceId: true } } },
  });
  return vinculo?.project ?? null;
}
