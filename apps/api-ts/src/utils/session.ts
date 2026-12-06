// Plane user session. The JWT carries `tv` (token version): the value of
// `users.token_updated_at` in milliseconds at the time of issue. When the
// user's marker changes (password changed or reset, user frozen, "sign out
// everywhere"), every token issued before stops being valid.
//
// The comparison is exact, not by `iat`: `iat` has second resolution, and a
// revocation in the same second as the login would let the old token through.

import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import prisma from "@db";
import { isSessionRevoked, readSessionVersion } from "@utils/session-rules";

export const JWT_SECRET_BYTES = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "plane-jwt-secret-change-in-production"
);

export const SESSION_TTL = "7d";

export type SessionSubject = { id: string; email: string; tokenUpdatedAt: Date | null };

export { isSessionRevoked, readSessionVersion };

export async function signSessionToken(subject: SessionSubject): Promise<string> {
  return new SignJWT({ sub: subject.id, email: subject.email, tv: subject.tokenUpdatedAt?.getTime() ?? 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(SESSION_TTL)
    .sign(JWT_SECRET_BYTES);
}

/** Only the cryptographic verification; `null` = missing, expired or tampered token. */
export async function readSessionClaims(rawToken: string | null | undefined): Promise<JWTPayload | null> {
  if (!rawToken) return null;
  try {
    const { payload } = await jwtVerify(rawToken, JWT_SECRET_BYTES);
    return typeof payload.sub === "string" && payload.sub ? payload : null;
  } catch {
    return null;
  }
}

/** Token from the Authorization header or, failing that, from the `plane_auth` cookie. */
export function readRawSessionToken(headers: Record<string, string | undefined>): string | null {
  const bearer = headers["authorization"];
  if (bearer?.startsWith("Bearer ")) return bearer.slice(7);
  const match = (headers["cookie"] ?? "").match(/(?:^|;\s*)plane_auth=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/**
 * The owner of a still-valid session: intact token, active user and
 * non-revoked session. `null` in any other case.
 */
export async function findSessionUser(rawToken: string | null | undefined) {
  const claims = await readSessionClaims(rawToken);
  if (!claims) return null;
  const user = await prisma.user.findFirst({ where: { id: String(claims.sub), isActive: true, deletedAt: null } });
  if (!user || isSessionRevoked(readSessionVersion(claims), user.tokenUpdatedAt)) return null;
  return user;
}

/**
 * Invalidates all the user's sessions from now on. Returns the user with
 * the new marker, for whoever wants to issue the current session's token next.
 */
export function revokeUserSessions(userId: string, data: Record<string, unknown> = {}) {
  return prisma.user.update({
    where: { id: userId },
    data: { ...data, tokenUpdatedAt: new Date() },
    select: { id: true, email: true, tokenUpdatedAt: true },
  });
}
