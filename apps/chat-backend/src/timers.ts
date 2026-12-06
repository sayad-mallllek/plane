// Background timers:
//  - SLA: active sessions where the client is waiting >10min for the attendant
//    → push alert.sla to the assigned attendant (UI plays sound + red borders),
//    unless the attendant paused the alert (40 min, src/atendente/alerta.ts).
//  - Lifecycle (src/ciclo-de-vida/): inactivity in the bot, in the queue and in
//    service; expired pause (3 days); WhatsApp end of day.

import prisma from "@db";
import { WITHOUT_PHONE } from "@/canais";
import { runFimDoDia } from "@/ciclo-de-vida/fim-do-dia";
import { runInatividade } from "@/ciclo-de-vida/inatividade";
import { runPausasVencidas } from "@/ciclo-de-vida/pausa";
import { shouldAlertSla } from "@/atendente/alerta";
import { sendToUser } from "@/ws/hub";

// A call (channel "phone") stays out of the SLA and inactivity: there is no customer
// typing on the other end. Inactivity uses the same WITHOUT_PHONE.
//
// The alert goes ONLY to the agent. Before, it also went to the customer socket, which has
// nothing to do with it (and would learn the team was late). The
// per-conversation alert pause and the rule live in src/atendente/alerta.ts.
export async function checkSla(agora = new Date()) {
  const active = await prisma.chatSession.findMany({
    where: { status: "active", assignedAttendantId: { not: null }, ...WITHOUT_PHONE },
    select: {
      id: true,
      assignedAttendantId: true,
      lastClientMessageAt: true,
      lastAttendantMessageAt: true,
      slaAlertPausedAt: true,
    },
  });
  for (const s of active.filter((sessao) => shouldAlertSla(sessao, agora))) {
    sendToUser(s.assignedAttendantId!, {
      type: "alert.sla",
      session_id: s.id,
      waiting_ms: agora.getTime() - s.lastClientMessageAt!.getTime(),
    });
  }
}

export function startTimers() {
  setInterval(() => {
    checkSla().catch((e) => console.error("[timers] sla", e));
    runInatividade().catch((e) => console.error("[timers] inatividade", e));
    runPausasVencidas().catch((e) => console.error("[timers] pausa", e));
    runFimDoDia().catch((e) => console.error("[timers] fim do dia", e));
  }, 60_000);
}
