/**
 * Service authentication for the internal routes (`/api/internal/*`), which the
 * chat calls without a logged-in user: the WhatsApp bot registers ombudsman cases,
 * résumés and email changes on behalf of the customer.
 *
 * The secret is shared by the two processes in `CHAT_SERVICE_TOKEN` and
 * travels in the `X-Service-Token` header. Without the secret configured the routes
 * are OFF (503): an empty token never counts as a token.
 */
import { timingSafeEqual } from "crypto";

export const SERVICE_TOKEN_HEADER = "x-service-token";

export function isServiceTokenValid(recebido: string | undefined, esperado: string | undefined): boolean {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

type Headers = Record<string, string | undefined>;

export function readServiceToken(env: Record<string, string | undefined> = process.env): string | undefined {
  return env.CHAT_SERVICE_TOKEN?.trim() || undefined;
}

// `esperado` is required on purpose: with a default value, passing `undefined`
// ("there is no token") would go back to reading the environment.
export function requireServiceToken(headers: Headers, esperado: string | undefined): void {
  if (!esperado) throw { status: 503, message: "Chat integration is not configured." };
  if (isServiceTokenValid(headers[SERVICE_TOKEN_HEADER], esperado)) return;
  throw { status: 401, message: "Invalid service credential." };
}
