import { Elysia } from "elysia";
import prisma from "@db";
import { isRotaSemRastro } from "@utils/rota-sem-rastro";
import { isSessionRevoked, readSessionClaims, readSessionVersion } from "@utils/session";

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  isInstanceAdmin: boolean;
  isSuperuser: boolean;
};

const AUTH_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  isInstanceAdmin: true,
  isSuperuser: true,
} as const;

async function resolveApiKey(apiKey: string, isSemRastro = false): Promise<AuthUser | null> {
  const token = await prisma.apiToken.findUnique({
    where: { token: apiKey, isActive: true },
    include: {
      user: { select: { ...AUTH_USER_SELECT, isActive: true } },
    },
  });
  if (!token) return null;
  if (token.expiredAt && token.expiredAt < new Date()) return null;
  // Frozen or deactivated user also loses API key access.
  if (token.user.isActive === false) return null;
  // Route without trace (anonymous report): "last use" would be the exact time of the report.
  if (!isSemRastro) prisma.apiToken.update({ where: { id: token.id }, data: { lastUsed: new Date() } }).catch(() => {});
  const { isActive: _isActive, ...user } = token.user;
  return user;
}

/**
 * Temporary infrastructure failure (database down, pool exhausted).
 * Needs its own type because a generic `catch` here turned
 * unavailability into 401: to the user this looked like a random logout,
 * and the front end would also clear the session. Invalid token is 401; database down is 503.
 */
class AuthUnavailableError extends Error {}

async function resolveJwt(rawToken: string): Promise<AuthUser | null> {
  const claims = await readSessionClaims(rawToken);
  if (!claims) return null;
  // Outside the try: a database error must NOT become "invalid credential".
  const found = await prisma.user.findUnique({
    where: { id: String(claims.sub), isActive: true, deletedAt: null },
    select: { ...AUTH_USER_SELECT, tokenUpdatedAt: true },
  });
  if (!found || isSessionRevoked(readSessionVersion(claims), found.tokenUpdatedAt)) return null;
  const { tokenUpdatedAt: _tokenUpdatedAt, ...user } = found;
  return user;
}

/** Runs an authentication attempt, converting a database failure into 503. */
async function tentar(resolver: () => Promise<AuthUser | null>): Promise<AuthUser | null> {
  try {
    return await resolver();
  } catch (error) {
    throw new AuthUnavailableError("Authentication service unavailable. Please try again.", { cause: error });
  }
}

type Cabecalhos = Record<string, string | undefined>;

/**
 * How the person got in. The session (cookie or Bearer) is a person on screen; the
 * API key is a script or integration. Some rules only apply to people: changing
 * the ticket stage requires a comment first (@modules/issue/movimentacao.rules).
 */
export type Credencial = "sessao" | "chave-de-api";

export type Autenticado = { user: AuthUser; credencial: Credencial };

type Tentativa = { credencial: Credencial; resolver: () => Promise<AuthUser | null> };

function buildTentativas(headers: Cabecalhos, request: Request): Tentativa[] {
  const tentativas: Tentativa[] = [];

  // 1. X-Api-Key header
  const apiKey = headers["x-api-key"];
  const isSemRastro = isRotaSemRastro(request.method, new URL(request.url).pathname);
  if (apiKey) tentativas.push({ credencial: "chave-de-api", resolver: () => resolveApiKey(apiKey, isSemRastro) });

  // 2. Bearer token from Authorization header
  const authHeader = headers["authorization"];
  if (authHeader?.startsWith("Bearer ")) {
    tentativas.push({ credencial: "sessao", resolver: () => resolveJwt(authHeader.slice(7)) });
  }

  // 3. JWT from plane_auth cookie (Elysia built-in cookie access)
  const match = (headers["cookie"] ?? "").match(/(?:^|;\s*)plane_auth=([^;]+)/);
  if (match?.[1]) tentativas.push({ credencial: "sessao", resolver: () => resolveJwt(decodeURIComponent(match[1])) });

  return tentativas;
}

/**
 * Who is speaking and with which credential, or `null` when there is no valid
 * credential. A database failure remains `AuthUnavailableError`.
 */
export async function resolveAutenticado(headers: Cabecalhos, request: Request): Promise<Autenticado | null> {
  // Serial on purpose: the first valid credential wins, in the order above.
  for (const { credencial, resolver } of buildTentativas(headers, request)) {
    // oxlint-disable-next-line no-await-in-loop
    const user = await tentar(resolver);
    if (user) return { user, credencial };
  }
  return null;
}

/**
 * Who is speaking, or `null` when there is no credential at all. Does not refuse:
 * it is for routes that accept MORE THAN ONE form of authentication (the TV panel
 * accepts a Plane session or a panel key). A database failure remains
 * `AuthUnavailableError`, never "invalid credential".
 */
export async function resolveUsuarioOpcional(headers: Cabecalhos, request: Request): Promise<AuthUser | null> {
  return (await resolveAutenticado(headers, request))?.user ?? null;
}

export const authPlugin = new Elysia({ name: "auth" }).derive({ as: "global" }, async (ctx) => {
  try {
    const autenticado = await resolveAutenticado(ctx.headers, ctx.request);
    if (autenticado) return autenticado;
  } catch (error) {
    if (!(error instanceof AuthUnavailableError)) throw error;
    console.error("[auth] failed to resolve credential:", error.cause);
    ctx.set.status = 503;
    throw new Error(error.message, { cause: error });
  }

  ctx.set.status = 401;
  throw new Error("Authentication credentials were not provided.");
});
