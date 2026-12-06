/**
 * "Forgot my password" for the customer portal account.
 *
 * Same core as Plane (`utils/password-reset-flow.ts`) with `kind = portal`:
 * single-use token, with an expiry, only the hash stored. The response to the request is
 * the same whether or not the email is registered. Changing the password invalidates the
 * portal badges issued earlier (`portal_accounts.token_updated_at`).
 */

import prisma from "@db";
import { espacoPeloSlug, hashSenha, normalizeEmail } from "@modules/portal/conta";
import { readAppBaseUrl, sendEmail } from "@utils/email";
import { createFieldError } from "@utils/field-error";
import { RESET_TOKEN_MINUTES, decodeUid, encodeUid, type ResetTokenState } from "@utils/password-reset";
import { RESET_KINDS, consumeResetTokens, issueResetToken, readResetState } from "@utils/password-reset-flow";

const SENHA_MINIMA = 8;
const KIND = RESET_KINDS.PORTAL;

// The customer does not need to know whether the link expired, was used or never existed:
// in all three cases they request another.
const LINK_INVALIDO = "This link is no longer valid. Request a new one with Forgot my password.";

const TOKEN_ERRORS: Record<Exclude<ResetTokenState, "valid">, string> = {
  invalid: LINK_INVALIDO,
  used: LINK_INVALIDO,
  expired: LINK_INVALIDO,
};

export type PedidoDeRedefinicao = { workspace: unknown; conta: unknown; token: unknown; senha: unknown };

function buildPortalResetUrl(slug: string, contaId: string, token: string): string {
  const params = new URLSearchParams({ workspace: slug, conta: encodeUid(contaId), redefinir: token });
  return `${readAppBaseUrl()}/portal/?${params.toString()}`;
}

/** Sends the link to the active account with this email in the workspace; with no account, does nothing. */
export async function requestPortalReset(slug: string, email: unknown, requestIp: string | null): Promise<void> {
  const espaco = await espacoPeloSlug(slug);
  if (!espaco) return;
  const conta = await prisma.portalAccount.findFirst({
    where: { workspaceId: espaco.id, email: normalizeEmail(email), isActive: true, deletedAt: null },
    select: { id: true, email: true, name: true },
  });
  if (!conta) return;
  await sendPortalResetLink({ slug, nome: espaco.name }, conta, requestIp);
}

type ContaDoLink = { id: string; email: string; name: string };

/**
 * Issues the token and sends the new-password link. Used by the customer's "forgot my password"
 * and by the accounts screen's "reset password".
 */
export async function sendPortalResetLink(
  espaco: { slug: string; nome: string },
  conta: ContaDoLink,
  requestIp: string | null
): Promise<void> {
  const { slug } = espaco;
  const token = await issueResetToken(KIND, conta.id, requestIp);
  await sendEmail(conta.email, {
    subject: `${espaco.nome}: new portal password`,
    title: `Hello, ${conta.name}`,
    paragraphs: [
      "We received a request to create a new password for the request portal.",
      `The link is valid for ${RESET_TOKEN_MINUTES} minutes and can be used only once.`,
      "If you did not request this, ignore this message. Your current password remains valid.",
    ],
    action: { label: "Create new password", url: buildPortalResetUrl(slug, conta.id, token) },
  });
}

/** The link's account, if it belongs to this workspace. */
async function findContaDoLink(pedido: PedidoDeRedefinicao) {
  const espaco = await espacoPeloSlug(String(pedido.workspace ?? ""));
  const contaId = decodeUid(String(pedido.conta ?? ""));
  if (!espaco || !contaId) return null;
  return prisma.portalAccount.findFirst({
    where: { id: contaId, workspaceId: espaco.id, deletedAt: null },
    select: { id: true, workspaceId: true, email: true },
  });
}

/**
 * Changes the password with the link token. A short password does not use up the link: the customer
 * picks another. On change, the other pending links stop being valid.
 */
export async function applyPortalReset(pedido: PedidoDeRedefinicao) {
  const conta = await findContaDoLink(pedido);
  const state = await readResetState(KIND, conta?.id ?? null, String(pedido.token ?? ""));
  if (state !== "valid") throw createFieldError("token", TOKEN_ERRORS[state]);
  const senha = typeof pedido.senha === "string" ? pedido.senha : "";
  if (senha.length < SENHA_MINIMA) {
    throw createFieldError("senha", `The password must be at least ${SENHA_MINIMA} characters.`);
  }

  const hash = await hashSenha(senha);
  const now = new Date();
  const contaValida = conta as NonNullable<typeof conta>;
  await prisma.$transaction(async (tx) => {
    await tx.portalAccount.update({ where: { id: contaValida.id }, data: { password: hash, tokenUpdatedAt: now } });
    await consumeResetTokens(tx, KIND, contaValida.id, now);
  });
  return contaValida;
}
