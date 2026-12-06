/**
 * End of day (`zapi/cron.php` of the SAC): at the configured time (or at the end of
 * business hours), still-open WhatsApp conversations are closed with a notice
 * to the customer. WhatsApp only: the site chat closes together with the window, and the
 * call (W06) is not a written conversation.
 *
 * Idempotent without keeping state: it only closes what was opened BEFORE today's
 * cutoff. Whoever writes after the cutoff opens a new conversation and waits for tomorrow's
 * cutoff; restarting the process repeats nothing.
 */

import prisma from "@db";
import { CAUSA_DO_FIM } from "@/ciclo-de-vida/abandono";
import { closeAtendimento } from "@/ciclo-de-vida/encerrar";
import { buildCorteDoDia } from "@/ciclo-de-vida/fim-do-dia-regras";
import { readFusoDoWorkspace } from "@/presence";
import { runInSequence } from "@/sequencia";

const STATUS_ABERTOS = ["bot", "queued", "active", "paused"];

type Janela = { weekday: number | string; start_time: string; end_time: string };

async function closeDoEspaco(
  cfg: { workspaceId: string; endOfDayTime: string | null; endOfDayMessage: string; businessHours: unknown },
  agora: Date
) {
  const corte = buildCorteDoDia({
    agora,
    fuso: await readFusoDoWorkspace(cfg.workspaceId),
    horario: cfg.endOfDayTime,
    expediente: Array.isArray(cfg.businessHours) ? (cfg.businessHours as Janela[]) : [],
  });
  if (!corte) return;
  const abertas = await prisma.chatSession.findMany({
    where: {
      workspaceId: cfg.workspaceId,
      channel: "whatsapp",
      status: { in: STATUS_ABERTOS },
      createdAt: { lt: corte },
    },
    select: { id: true },
  });
  await runInSequence(
    abertas,
    ({ id }) => closeAtendimento({ sessionId: id, causa: CAUSA_DO_FIM.FIM_DO_DIA, mensagem: cfg.endOfDayMessage }),
    "fim-do-dia"
  );
}

/** One pass of the timer. `workspaceId` restricts to one space (tests). */
export async function runFimDoDia(agora = new Date(), workspaceId?: string) {
  const espacos = await prisma.botConfig.findMany({
    where: { endOfDayEnabled: true, ...(workspaceId ? { workspaceId } : {}) },
    select: { workspaceId: true, endOfDayTime: true, endOfDayMessage: true, businessHours: true },
  });
  await runInSequence(espacos, (cfg) => closeDoEspaco(cfg, agora), "fim-do-dia");
}
