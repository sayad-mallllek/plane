/**
 * Holiday calendar of the Hours tab, stored in `chat_bot_config.holidays`.
 * Who asks "is it open?" is `isWithinBusinessHours` (src/presence.ts).
 */

import prisma from "@db";
import { requireValid } from "@/atendente/errors";
import { parseFeriados, readFeriadosGravados } from "@/atendente/feriados";

export async function readFeriados(slug: string) {
  const cfg = await prisma.botConfig.findUnique({ where: { workspaceId: slug }, select: { holidays: true } });
  return { results: readFeriadosGravados(cfg?.holidays) };
}

/** The list is REPLACED entirely. */
export async function saveFeriados(slug: string, body: unknown) {
  const feriados = requireValid(parseFeriados(body));
  await prisma.botConfig.upsert({
    where: { workspaceId: slug },
    create: { workspaceId: slug, holidays: feriados },
    update: { holidays: feriados },
  });
  return { results: feriados };
}
