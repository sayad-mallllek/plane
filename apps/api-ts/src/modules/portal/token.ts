/**
 * The customer portal badge.
 *
 * It is deliberately a DIFFERENT badge: the portal account is not a Plane user, does not
 * take a seat and cannot open any authenticated route of the product. The role
 * stored inside the token is what separates the two worlds: Plane's `authPlugin`
 * looks up a user by `sub` and would find nothing, but relying on that
 * would be relying on an accident. Here the refusal is explicit.
 *
 * `tv` is the session version (`portal_accounts.token_updated_at` in ms), with the
 * same rule as Plane (`utils/session-rules.ts`): changing the password invalidates
 * the badges issued earlier.
 */

import { SignJWT, jwtVerify } from "jose";

const SEGREDO = new TextEncoder().encode(process.env.JWT_SECRET ?? "plane-jwt-secret-change-in-production");
const PAPEL = "portal";
const VALIDADE = "7d";

export type CrachaDoPortal = { contaId: string; workspaceId: string; versao: unknown };

export async function signTokenDoPortal(
  contaId: string,
  workspaceId: string,
  tokenUpdatedAt: Date | number | null | undefined
): Promise<string> {
  const versao = tokenUpdatedAt instanceof Date ? tokenUpdatedAt.getTime() : (tokenUpdatedAt ?? 0);
  return new SignJWT({ role: PAPEL, wid: workspaceId, tv: versao })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(contaId)
    .setIssuedAt()
    .setExpirationTime(VALIDADE)
    .sign(SEGREDO);
}

/** `null` for a missing, expired or tampered token, or one that is not from the portal. */
export async function readTokenDoPortal(bruto: string | null | undefined): Promise<CrachaDoPortal | null> {
  if (!bruto) return null;
  try {
    const { payload } = await jwtVerify(bruto, SEGREDO);
    if (payload.role !== PAPEL || !payload.sub || !payload.wid) return null;
    return { contaId: String(payload.sub), workspaceId: String(payload.wid), versao: payload.tv };
  } catch {
    return null;
  }
}
