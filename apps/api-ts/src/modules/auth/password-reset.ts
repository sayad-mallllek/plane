// "Forgot my password" for the Plane user: requests the link by email and changes the
// password with the link token. The token is single-use, expires, and only its hash is
// stored. Changing the password drops all open sessions.

import prisma from "@db";
import { readAppBaseUrl, sendEmail } from "@utils/email";
import { RESET_TOKEN_MINUTES, decodeUid, encodeUid, type ResetTokenState } from "@utils/password-reset";
import { RESET_KINDS, consumeResetTokens, issueResetToken, readResetState } from "@utils/password-reset-flow";

const RESET_KIND = RESET_KINDS.USER;
const BCRYPT = { algorithm: "bcrypt", cost: 12 } as const;
export const MIN_PASSWORD_LENGTH = 8;

// Codes the reset screen already understands (packages/constants, EAuthErrorCodes).
export const RESET_ERROR_CODES = {
  INVALID_PASSWORD: "5020",
  PASSWORD_TOO_WEAK: "5021",
  INVALID_PASSWORD_TOKEN: "5125",
  EXPIRED_PASSWORD_TOKEN: "5130",
} as const;

export type ResetErrorCode = (typeof RESET_ERROR_CODES)[keyof typeof RESET_ERROR_CODES];

export type ResetOutcome = { ok: true; userId: string } | { ok: false; errorCode: ResetErrorCode };

const TOKEN_STATE_ERRORS: Record<Exclude<ResetTokenState, "valid">, ResetErrorCode> = {
  invalid: RESET_ERROR_CODES.INVALID_PASSWORD_TOKEN,
  used: RESET_ERROR_CODES.INVALID_PASSWORD_TOKEN,
  expired: RESET_ERROR_CODES.EXPIRED_PASSWORD_TOKEN,
};

export function buildResetUrl(userId: string, token: string, email: string): string {
  const params = new URLSearchParams({ uidb64: encodeUid(userId), token, email });
  return `${readAppBaseUrl()}/accounts/reset-password?${params.toString()}`;
}

async function sendResetEmail(user: { id: string; email: string; firstName: string }, token: string) {
  await sendEmail(user.email, {
    subject: "Password reset",
    title: user.firstName ? `Hello, ${user.firstName}` : "Hello",
    paragraphs: [
      "We received a request to create a new password for your account.",
      `The link is valid for ${RESET_TOKEN_MINUTES} minutes and can be used only once.`,
      "If you did not request this, ignore this message. Your current password remains valid.",
    ],
    action: { label: "Create new password", url: buildResetUrl(user.id, token, user.email) },
  });
}

/**
 * Generates the token and sends the link. Unknown email, inactive or frozen account
 * receive nothing, and the caller is not told: the response is always the same.
 */
export async function requestPasswordReset(email: string, requestIp: string | null): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { email: email.toLowerCase().trim(), isActive: true, deletedAt: null },
    select: { id: true, email: true, firstName: true },
  });
  if (!user) return;
  await sendResetEmail(user, await issueResetToken(RESET_KIND, user.id, requestIp));
}

function readPasswordError(password: unknown): ResetErrorCode | null {
  if (typeof password !== "string" || !password) return RESET_ERROR_CODES.INVALID_PASSWORD;
  if (password.length < MIN_PASSWORD_LENGTH) return RESET_ERROR_CODES.PASSWORD_TOO_WEAK;
  return null;
}

/**
 * Changes the password with the link token. A weak password does not spend the token: the person
 * goes back to the screen and tries another. On change, all pending links of the
 * user become invalid and all sessions drop.
 */
export async function applyPasswordReset(uidb64: string, token: string, password: unknown): Promise<ResetOutcome> {
  const userId = decodeUid(uidb64);
  const state = await readResetState(RESET_KIND, userId, token);
  if (state !== "valid") return { ok: false, errorCode: TOKEN_STATE_ERRORS[state] };

  const passwordError = readPasswordError(password);
  if (passwordError) return { ok: false, errorCode: passwordError };

  const hash = await Bun.password.hash(password as string, BCRYPT);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId as string },
      data: { password: hash, isPasswordAutoset: false, tokenUpdatedAt: now },
    });
    await consumeResetTokens(tx, RESET_KIND, userId as string, now);
  });
  return { ok: true, userId: userId as string };
}
