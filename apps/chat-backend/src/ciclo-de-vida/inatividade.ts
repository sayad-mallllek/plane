/**
 * Customer inactivity, in the two moments of the conversation:
 *
 *  - in the bot or queue: asks at 10 minutes and closes 10 minutes later
 *    (queue abandonment, type 3);
 *  - in service: the agent wrote and the customer went silent. At 10 minutes the
 *    bot asks "1 continues, 99 closes" (`zapi/buscaCliAbandonouResp.php`)
 *    and, with no reply in another 10, closes as abandonment due to inactivity (type 5).
 *
 * A call (`channel = "phone"`, W06) is not a written conversation: left out.
 */

import prisma from "@db";
import { WITHOUT_PHONE } from "@/canais";
import { CAUSA_DO_FIM } from "@/ciclo-de-vida/abandono";
import { closeAtendimento } from "@/ciclo-de-vida/encerrar";
import {
  PRAZO_DE_INATIVIDADE_MS,
  RESPOSTA_DE_INATIVIDADE,
  type RespostaDeInatividade,
  isAguardandoCliente,
  isPerguntaVencida,
  parseRespostaDeInatividade,
} from "@/ciclo-de-vida/inatividade-regras";
import { persistAndBroadcast } from "@/messages";
import { deliverOutbound } from "@/outbound";
import { runInSequence } from "@/sequencia";

const PERGUNTA_DO_ROBO = "Do you still need help?";
const PERGUNTA_EM_ATENDIMENTO =
  "You have not replied for more than 10 minutes. Type *1* to continue the conversation or *99* to close it.";
const ENCERRAMENTO_POR_INATIVIDADE = "Conversation closed due to inactivity. Protocol: {protocol}";
const NAO_ENTENDI = "I did not understand. Type *1* to continue the conversation or *99* to close it.";
const CLIENTE_CONTINUOU = "The customer answered the inactivity question and wants to continue the conversation.";
const CLIENTE_ENCERROU = "Thank you for contacting us. The conversation has been closed. Protocol: {protocol}";

const SELECT = {
  id: true,
  workspaceId: true,
  protocol: true,
  channel: true,
  clientPhone: true,
  status: true,
  createdAt: true,
  lastClientMessageAt: true,
  lastAttendantMessageAt: true,
  idlePromptedAt: true,
} as const;

type Sessao = {
  id: string;
  workspaceId: string;
  channel: string;
  clientPhone: string | null;
  createdAt: Date;
  lastClientMessageAt: Date | null;
  lastAttendantMessageAt: Date | null;
  idlePromptedAt: Date | null;
};

const readConfig = (workspaceId: string) =>
  prisma.botConfig.findUnique({
    where: { workspaceId },
    select: { idlePromptMessage: true, idleCloseMessage: true, activeIdlePromptMessage: true },
  });

async function askCliente(s: Sessao, texto: string) {
  await deliverOutbound(s, { sender: "bot", type: "text", text: texto });
  await prisma.chatSession.update({ where: { id: s.id }, data: { idlePromptedAt: new Date() } });
}

async function closeInativa(s: Sessao) {
  const cfg = await readConfig(s.workspaceId);
  await closeAtendimento({
    sessionId: s.id,
    causa: CAUSA_DO_FIM.INATIVIDADE,
    mensagem: cfg?.idleCloseMessage ?? ENCERRAMENTO_POR_INATIVIDADE,
  });
}

/** Bot and queue: the last activity is the customer's (or the opening). */
async function checkRoboEFila(s: Sessao, agora: number) {
  if (isPerguntaVencida(s, agora)) return closeInativa(s);
  if (s.idlePromptedAt) return;
  const ultima = (s.lastClientMessageAt ?? s.createdAt).getTime();
  if (agora - ultima <= PRAZO_DE_INATIVIDADE_MS) return;
  const cfg = await readConfig(s.workspaceId);
  await askCliente(s, cfg?.idlePromptMessage ?? PERGUNTA_DO_ROBO);
}

/** In service: only silence after the agent's message counts. */
async function checkEmAtendimento(s: Sessao, agora: number) {
  if (isPerguntaVencida(s, agora)) return closeInativa(s);
  if (s.idlePromptedAt || !isAguardandoCliente(s, agora)) return;
  const cfg = await readConfig(s.workspaceId);
  await askCliente(s, cfg?.activeIdlePromptMessage ?? PERGUNTA_EM_ATENDIMENTO);
}

const VERIFICACAO_POR_STATUS: Record<string, (s: Sessao, agora: number) => Promise<unknown>> = {
  bot: checkRoboEFila,
  queued: checkRoboEFila,
  active: checkEmAtendimento,
};

/** One pass of the timer. `workspaceId` restricts to one space (tests). */
export async function runInatividade(agora = Date.now(), workspaceId?: string) {
  const sessoes = await prisma.chatSession.findMany({
    where: {
      status: { in: Object.keys(VERIFICACAO_POR_STATUS) },
      ...WITHOUT_PHONE,
      ...(workspaceId ? { workspaceId } : {}),
    },
    select: SELECT,
  });
  await runInSequence(sessoes, (s) => VERIFICACAO_POR_STATUS[s.status]!(s, agora), "inatividade");
}

type Resposta = (s: Sessao & { status: string }) => Promise<void>;

const RESPOSTAS: Record<RespostaDeInatividade, Resposta> = {
  [RESPOSTA_DE_INATIVIDADE.ENCERRAR]: async (s) => {
    await closeAtendimento({ sessionId: s.id, causa: CAUSA_DO_FIM.CLIENTE_ENCERROU, mensagem: CLIENTE_ENCERROU });
  },
  [RESPOSTA_DE_INATIVIDADE.CONTINUAR]: async (s) => {
    await prisma.chatSession.update({ where: { id: s.id }, data: { idlePromptedAt: null } });
    await persistAndBroadcast({ sessionId: s.id, sender: "system", type: "event", text: CLIENTE_CONTINUOU });
  },
  // The customer's message has already reached the agent (it was stored before); only repeats the question.
  [RESPOSTA_DE_INATIVIDADE.INVALIDA]: async (s) => {
    await deliverOutbound(s, { sender: "bot", type: "text", text: NAO_ENTENDI });
  },
};

/**
 * Customer's answer to the question asked in service. Returns `false` when
 * there was no pending question; then the message is ordinary conversation.
 */
export async function handleRespostaDeInatividade(sessionId: string, texto: string): Promise<boolean> {
  const s = await prisma.chatSession.findUnique({ where: { id: sessionId }, select: SELECT });
  if (!s || s.status !== "active" || !s.idlePromptedAt) return false;
  await RESPOSTAS[parseRespostaDeInatividade(texto)](s);
  return true;
}
