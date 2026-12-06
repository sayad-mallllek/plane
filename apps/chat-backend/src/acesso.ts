/**
 * REST route guard based on the action matrix (src/permissoes.ts): who the
 * person is and whether they have the chat action IN THIS space. Returns the id or the
 * ready-made error response, so the route can exit early without `throw` (Elysia modules do not
 * inherit the app's `onError` when tested in isolation).
 */

import { resolveAttendant } from "@/auth";
import { type ChatAction, hasChatAction } from "@/permissoes";

export type Negado = { status: 401 | 403 | 404; body: { detail: string } };

const NAO_AUTENTICADO: Negado = { status: 401, body: { detail: "Not authenticated." } };
const SEM_PERMISSAO: Negado = { status: 403, body: { detail: "You do not have permission for this action in the chat." } };

export async function authorizeChat(
  slug: string,
  headers: unknown,
  action: ChatAction
): Promise<{ userId: string } | Negado> {
  const user = await resolveAttendant(headers);
  if (!user) return NAO_AUTENTICADO;
  if (!(await hasChatAction(slug, user.id, action))) return SEM_PERMISSAO;
  return { userId: user.id };
}

export const isNegado = <T extends object>(r: T | Negado): r is Negado => "status" in r;
