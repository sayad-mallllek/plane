// Pure rule of the session version, with no database and no dependency: the JWT carries `tv`
// (the user's `token_updated_at` in milliseconds at issuance) and stops being valid
// when the user's marker changes.
//
// The comparison is exact, not by `iat`: `iat` has one-second resolution, and a
// revocation in the same second as the login would let the old token through.
//
// The chat-backend does not see this file in production (its image only carries its
// own folder). It has a copy in `apps/chat-backend/src/sessao.ts`, and the chat's
// test `tests/sessao-igual-ao-api-ts.test.ts` checks, case by case, that
// the two answer the same.

import type { JWTPayload } from "jose";

export function readSessionVersion(payload: JWTPayload): unknown {
  return payload.tv;
}

export function isSessionRevoked(tokenVersion: unknown, tokenUpdatedAt: Date | null | undefined): boolean {
  if (!tokenUpdatedAt) return false;
  return tokenVersion !== tokenUpdatedAt.getTime();
}
