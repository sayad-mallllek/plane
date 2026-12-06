/**
 * Live monitor (`chat.relatorios`), in the chat dashboard: who is in the queue and
 * for how long, conversations in service with the idle time, the day's abandonments
 * and the queue, service and reply times. Calls (channel `phone`)
 * are left out: there is no customer typing. Legacy: `intranet/chatger/`.
 *
 * Reads the whole day in two queries (conversations and messages) and aggregates
 * in memory (`monitor-regras.ts`); no per-row `_count`.
 */

import prisma from "@db";
import { readAlertaPausadoAte } from "@/atendente/alerta";
import { computeTempos } from "@/atendente/monitor-regras";
import { WITHOUT_PHONE } from "@/canais";
import { isAbandonado, rotuloDoAbandono } from "@/ciclo-de-vida/abandono";
import { inicioDoDiaNoFuso } from "@/presence";
import { attendantName } from "@/users";

const segundosDesde = (instante: Date, agora: Date) =>
  Math.max(0, Math.round((agora.getTime() - instante.getTime()) / 1000));

/** Last message from either side; with no messages at all, the conversation opening. */
function readUltimaAtividade(s: {
  createdAt: Date;
  lastClientMessageAt: Date | null;
  lastAttendantMessageAt: Date | null;
}) {
  const mensagens = [s.lastClientMessageAt, s.lastAttendantMessageAt].filter((d): d is Date => d !== null);
  return mensagens.length ? new Date(Math.max(...mensagens.map((d) => d.getTime()))) : s.createdAt;
}

async function readFila(slug: string, agora: Date) {
  const fila = await prisma.chatSession.findMany({
    where: { workspaceId: slug, status: { in: ["bot", "queued"] }, ...WITHOUT_PHONE },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      protocol: true,
      status: true,
      channel: true,
      clientName: true,
      clientPhone: true,
      projectName: true,
      createdAt: true,
    },
  });
  return fila.map((s) => ({
    id: s.id,
    protocol: s.protocol,
    status: s.status,
    channel: s.channel,
    client_name: s.clientName ?? s.clientPhone,
    project_name: s.projectName,
    espera_seg: segundosDesde(s.createdAt, agora),
  }));
}

/** Idle = since the last message from either side; whoever wrote last waits for the other. */
async function readAtivos(slug: string, agora: Date) {
  const ativos = await prisma.chatSession.findMany({
    where: { workspaceId: slug, status: { in: ["active", "paused"] }, ...WITHOUT_PHONE },
    select: {
      id: true,
      protocol: true,
      status: true,
      channel: true,
      clientName: true,
      clientPhone: true,
      projectName: true,
      assignedAttendantId: true,
      createdAt: true,
      lastClientMessageAt: true,
      lastAttendantMessageAt: true,
      slaAlertPausedAt: true,
    },
  });
  const linhas = await Promise.all(
    ativos.map(async (s) => {
      const cliente = s.lastClientMessageAt?.getTime() ?? 0;
      const atendente = s.lastAttendantMessageAt?.getTime() ?? 0;
      return {
        id: s.id,
        protocol: s.protocol,
        status: s.status,
        channel: s.channel,
        client_name: s.clientName ?? s.clientPhone,
        project_name: s.projectName,
        attendant_id: s.assignedAttendantId,
        attendant_name: s.assignedAttendantId ? await attendantName(s.assignedAttendantId) : null,
        parado_seg: segundosDesde(readUltimaAtividade(s), agora),
        aguardando: cliente > atendente ? "atendente" : "cliente",
        alerta_pausado: Boolean(readAlertaPausadoAte(s.slaAlertPausedAt, agora)),
      };
    })
  );
  return linhas.toSorted((a, b) => b.parado_seg - a.parado_seg);
}

type EncerradaHoje = { abandonType: number | null; endKind: string | null };

function countHoje(encerradas: EncerradaHoje[]) {
  const porTipo = new Map<number | null, number>();
  const abandonadas = encerradas.filter(isAbandonado);
  for (const s of abandonadas) porTipo.set(s.abandonType, (porTipo.get(s.abandonType) ?? 0) + 1);
  return {
    encerrados: encerradas.length,
    finalizados: encerradas.length - abandonadas.length,
    abandonados: abandonadas.length,
    por_tipo_abandono: [...porTipo.entries()]
      .toSorted(([a], [b]) => (a ?? 99) - (b ?? 99))
      .map(([tipo, total]) => ({ tipo, rotulo: rotuloDoAbandono(tipo), total })),
  };
}

async function readDoDia(slug: string) {
  const inicio = await inicioDoDiaNoFuso(slug);
  const [encerradas, doDia] = await Promise.all([
    prisma.chatSession.findMany({
      where: { workspaceId: slug, status: "closed", closedAt: { gte: inicio }, ...WITHOUT_PHONE },
      select: { abandonType: true, endKind: true },
    }),
    prisma.chatSession.findMany({
      where: { workspaceId: slug, createdAt: { gte: inicio }, ...WITHOUT_PHONE },
      select: { id: true, createdAt: true, closedAt: true, abandonType: true, endKind: true },
    }),
  ]);
  const mensagens = await prisma.chatMessage.findMany({
    where: { sessionId: { in: doDia.map((s) => s.id) }, sender: { in: ["client", "attendant"] }, deletedAt: null },
    select: { sessionId: true, sender: true, createdAt: true },
  });
  const sessoes = doDia.map((s) => ({
    id: s.id,
    createdAt: s.createdAt,
    closedAt: s.closedAt,
    abandonada: isAbandonado(s),
  }));
  return { hoje: countHoje(encerradas), tempos: computeTempos(sessoes, mensagens) };
}

export async function readMonitor(slug: string, agora = new Date()) {
  const [fila, ativos, doDia] = await Promise.all([readFila(slug, agora), readAtivos(slug, agora), readDoDia(slug)]);
  return { gerado_em: agora, fila, ativos, ...doDia };
}
