/**
 * The requirements AI configuration **read from the database**.
 *
 * It lives in its own file because `configuracao.ts` is pure on purpose (the
 * seeder imports it without opening a connection) and because two routes in different modules
 * need the same read: those of `ia-requisitos/` and the "Improve with AI" of the
 * `ai/` module.
 *
 * The read happens on every call: turning on and off takes effect immediately, without
 * restarting the server.
 */

import prisma from "@db";
import {CHAVE_CONFIG_IA, sanitizarConfigIa, type ConfigIaDoEspaco} from "@modules/ia-requisitos/configuracao";

/** What is stored for the workspace, with the contract defaults already applied. */
export async function configDoEspaco(workspaceId: string): Promise<ConfigIaDoEspaco> {
  const gravado = await prisma.workspaceSetting.findFirst({where: {workspaceId, key: CHAVE_CONFIG_IA}});
  return sanitizarConfigIa(gravado?.value);
}
