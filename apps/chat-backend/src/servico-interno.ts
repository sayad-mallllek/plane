/**
 * Authentication of internal routes (`/internal/*`), which only api-ts calls: the
 * secret `CHAT_SERVICE_TOKEN` is shared by both processes and travels in the
 * `X-Service-Token` header.
 *
 * Without the secret configured the route is OFF (503): an empty token is never
 * valid as a token.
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

type Set = { status?: number | string };
export type Recusa = { detail: string };

/** The request refusal (and the status in `set`), or null when the service identified itself. */
export function refuseServicoSemCredencial(headers: Record<string, string | undefined>, set: Set): Recusa | null {
  const esperado = process.env.CHAT_SERVICE_TOKEN?.trim();
  if (!esperado) {
    set.status = 503;
    return { detail: "Service integration not configured." };
  }
  if (isServiceTokenValid(headers[SERVICE_TOKEN_HEADER], esperado)) return null;
  set.status = 401;
  return { detail: "Invalid service credential." };
}
