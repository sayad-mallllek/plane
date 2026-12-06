/**
 * Conversation pause (`popChatAt_pausachat.php` of the SAC).
 *
 * It still makes sense with the WebSocket widget: the site conversation already survives
 * a page reload (`/sessions/active/` returns the browser's open
 * session), but without the pause inactivity would close after 20 minutes on whoever went
 * to fetch a document and comes back tomorrow. Paused, the conversation leaves the
 * inactivity rule; a customer who writes again resumes on their own; whoever does not return in
 * 3 days is abandonment of type 4.
 */

import prisma from "@db";
import { CAUSA_DO_FIM } from "@/ciclo-de-vida/abandono";
import { closeAtendimento } from "@/ciclo-de-vida/encerrar";
import { isPausaVencida } from "@/ciclo-de-vida/pausa-regras";
import { persistAndBroadcast } from "@/messages";
import { runInSequence } from "@/sequencia";
import { sendToWorkspace } from "@/ws/hub";

const AVISO_DE_PAUSA = "Conversation paused. When you can, just write here to continue.";
const AVISO_DE_RETOMADA = "Conversation resumed.";
const ENCERRAMENTO_DA_PAUSA =
  "Conversation closed because it stayed paused for more than 3 days. Protocol: {protocol}";

async function setStatus(
  sessionId: string,
  de: string,
  para: { status: string; pausedAt: Date | null },
  aviso: string
) {
  const alteradas = await prisma.chatSession.updateMany({
    where: { id: sessionId, status: de },
    data: { ...para, idlePromptedAt: null },
  });
  if (alteradas.count === 0) return false;
  const s = await prisma.chatSession.findUniqueOrThrow({ where: { id: sessionId }, select: { workspaceId: true } });
  await persistAndBroadcast({ sessionId, sender: "system", type: "event", text: aviso });
  sendToWorkspace(s.workspaceId, { type: "session.activity", session_id: sessionId });
  return true;
}

/** Only a conversation in service pauses. Returns whether it paused. */
export const pauseAtendimento = (sessionId: string) =>
  setStatus(sessionId, "active", { status: "paused", pausedAt: new Date() }, AVISO_DE_PAUSA);

/** Goes back to service: by the agent or by the client message. */
export const resumeAtendimento = (sessionId: string) =>
  setStatus(sessionId, "paused", { status: "active", pausedAt: null }, AVISO_DE_RETOMADA);

/** One pass of the timer. `workspaceId` restricts to one workspace (tests). */
export async function runPausasVencidas(agora = Date.now(), workspaceId?: string) {
  const pausadas = await prisma.chatSession.findMany({
    where: { status: "paused", ...(workspaceId ? { workspaceId } : {}) },
    select: { id: true, pausedAt: true, lastClientMessageAt: true },
  });
  await runInSequence(
    pausadas.filter((p) => isPausaVencida(p, agora)),
    (s) => closeAtendimento({ sessionId: s.id, causa: CAUSA_DO_FIM.PAUSA_VENCIDA, mensagem: ENCERRAMENTO_DA_PAUSA }),
    "pausa"
  );
}
