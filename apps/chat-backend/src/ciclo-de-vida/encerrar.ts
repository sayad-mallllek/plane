/**
 * The SINGLE closing path for a conversation: agent, customer, bot,
 * inactivity, expired pause and end of day all go through here.
 *
 * Before, each had its own copy (index.ts, timers.ts, bot/engine.ts) and
 * none said HOW the conversation ended, so the abandonment report had
 * nowhere to read from. Here the cause becomes `end_kind` and, when the customer
 * left, the SAC abandonment type (`abandon_type`).
 */

import prisma from "@db";
import { CHAT_AUDIT_ACTIONS, recordChatAudit } from "@/audit";
import { type CausaDoFim, classifyAbandono } from "@/ciclo-de-vida/abandono";
import { deliverOutbound } from "@/outbound";
import { requestRating } from "@/rating";
import { sendToSession, sendToWorkspace } from "@/ws/hub";

const MENSAGEM_PADRAO = "Atendimento encerrado. Protocolo: {protocol}";

export type Encerramento = {
  sessionId: string;
  causa: CausaDoFim;
  closedById?: string | null;
  /** Text sent to the customer; `{protocol}` is replaced by the protocol. Default: the configured message. */
  mensagem?: string | null;
};

const render = (texto: string, protocolo: string) => texto.replace(/\{protocol\}/g, protocolo);

async function readMensagem(workspaceId: string, mensagem?: string | null): Promise<string> {
  if (mensagem) return mensagem;
  const cfg = await prisma.botConfig.findUnique({ where: { workspaceId }, select: { closedMessage: true } });
  return cfg?.closedMessage ?? MENSAGEM_PADRAO;
}

export async function closeAtendimento({ sessionId, causa, closedById = null, mensagem }: Encerramento) {
  const antes = await prisma.chatSession.findUnique({ where: { id: sessionId } });
  if (!antes || antes.status === "closed") return null;

  const abandonType = classifyAbandono(causa, {
    status: antes.status,
    hasAttendantMessage: Boolean(antes.lastAttendantMessageAt),
  });
  // `updateMany` with the status in the condition: two simultaneous closings (the
  // timer and the agent in the same minute) do not send two farewells. And it does not throw
  // when the session disappeared midway (P2025 used to take down the process).
  const alteradas = await prisma.chatSession.updateMany({
    where: { id: sessionId, status: { not: "closed" } },
    data: {
      status: "closed",
      closedAt: new Date(),
      closedById,
      endKind: causa,
      abandonType,
      pausedAt: null,
      idlePromptedAt: null,
    },
  });
  if (alteradas.count === 0) return null;

  const s = await prisma.chatSession.findUniqueOrThrow({ where: { id: sessionId } });
  sendToSession(sessionId, { type: "session.closed", session_id: sessionId, protocol: s.protocol });
  sendToWorkspace(s.workspaceId, { type: "session.activity", session_id: sessionId });
  recordChatAudit({
    workspaceSlug: s.workspaceId,
    sessionId,
    action: CHAT_AUDIT_ACTIONS.CLOSE,
    userId: closedById,
    metadata: { protocolo: s.protocol, canal: s.channel, causa, abandono: abandonType },
  });
  await deliverOutbound(s, {
    sender: "system",
    type: "event",
    text: render(await readMensagem(s.workspaceId, mensagem), s.protocol),
  });
  await requestRating(s).catch((e) => console.error("[requestRating]", e));
  return s;
}
