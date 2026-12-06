/**
 * Plane session version (`users.token_updated_at`) applied to the chat.
 *
 * The Plane JWT carries `tv`, the user milestone in milliseconds at issue time.
 * When the milestone changes (password changed or reset, account frozen, "sign out of
 * everywhere"), every earlier token stops opening the chat too.
 *
 * The rule is that of `apps/api-ts/src/utils/session-rules.ts`. The chat container
 * does not carry the api-ts code, so the two functions are repeated here and
 * `tests/sessao-igual-ao-api-ts.test.ts` checks that they answer the same.
 */

import type { JWTPayload } from "jose";
import prisma from "@db";

export function readSessionVersion(payload: JWTPayload): unknown {
  return payload.tv;
}

export function isSessionRevoked(tokenVersion: unknown, tokenUpdatedAt: Date | null | undefined): boolean {
  if (!tokenUpdatedAt) return false;
  return tokenVersion !== tokenUpdatedAt.getTime();
}

type SessionRow = { is_active: boolean; token_updated_at: Date | null };

/**
 * Is this token session still valid? A disabled, frozen account or one with a revoked
 * session does not pass. Neither does a database down: without confirming, the chat denies.
 */
export async function isSessionValid(userId: string, payload: JWTPayload): Promise<boolean> {
  try {
    const [linha] = (await prisma.$queryRaw`
      SELECT is_active, token_updated_at FROM users
      WHERE id::text = ${userId} AND deleted_at IS NULL`) as SessionRow[];
    if (!linha?.is_active) return false;
    return !isSessionRevoked(readSessionVersion(payload), linha.token_updated_at);
  } catch (e) {
    console.error("[sessao] failed to check the session", e);
    return false;
  }
}
