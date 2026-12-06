// Core of "forgot my password", shared by the Plane user (`user`) and the
// customer portal account (`portal`): issue the token, check the token and spend it.
// The `kind` separates the two worlds: one's token is never valid in the other.

import prisma from "@db";
import type { Prisma } from "@prisma/client";
import {
  RESET_TOKEN_MINUTES,
  buildResetExpiry,
  generateResetToken,
  hashResetToken,
  readResetTokenState,
  type ResetTokenState,
} from "@utils/password-reset";

export const RESET_KINDS = { USER: "user", PORTAL: "portal" } as const;
export type ResetKind = (typeof RESET_KINDS)[keyof typeof RESET_KINDS];

/** Stores the hash of a new token and returns the plain token (it only goes in the link). */
export async function issueResetToken(kind: ResetKind, subjectId: string, requestIp: string | null): Promise<string> {
  const token = generateResetToken();
  await prisma.passwordResetToken.create({
    data: {
      kind,
      subjectId,
      tokenHash: hashResetToken(token),
      expiresAt: buildResetExpiry(new Date(), RESET_TOKEN_MINUTES),
      requestIp,
    },
  });
  return token;
}

/** Token state for this target: valid, used, expired or nonexistent. */
export async function readResetState(
  kind: ResetKind,
  subjectId: string | null,
  token: string
): Promise<ResetTokenState> {
  if (!subjectId || !token) return "invalid";
  const row = await prisma.passwordResetToken.findFirst({
    where: { kind, subjectId, tokenHash: hashResetToken(token) },
  });
  return readResetTokenState(row, new Date());
}

/** On change, all of the target's pending links stop being valid. */
export function consumeResetTokens(tx: Prisma.TransactionClient, kind: ResetKind, subjectId: string, now: Date) {
  return tx.passwordResetToken.updateMany({ where: { kind, subjectId, usedAt: null }, data: { usedAt: now } });
}
