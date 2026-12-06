/**
 * Bulk messaging guard: who the person is and whether they have `chat.disparo` IN THIS space,
 * via the action matrix (src/permissoes.ts). Every route of the module goes through here.
 */

import { resolveAttendant, type PlaneUser } from "@/auth";
import { NotAutenticadoError, WithoutPermissaoError } from "@/disparo/erros";
import { CHAT_ACTION, hasChatAction } from "@/permissoes";

export async function requireDisparo(slug: string, headers: unknown): Promise<PlaneUser> {
  const user = await resolveAttendant(headers);
  if (!user) throw new NotAutenticadoError();
  if (!(await hasChatAction(slug, user.id, CHAT_ACTION.DISPARO))) throw new WithoutPermissaoError();
  return user;
}
