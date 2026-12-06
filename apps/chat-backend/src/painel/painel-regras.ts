/**
 * Support TV panel (the SAC `chatger` tabs: In Service,
 * Paused, Not Started, Waiting, Inactive and Chat Closed).
 *
 * This is where our lifecycle is translated into the legacy tabs, and the
 * time each tab shows — which is NOT the same in all of them: whoever is in the queue
 * has waited since the conversation opened; whoever is in service is idle
 * since the last message from either side; whoever has already closed has a duration.
 *
 * Pure: conversations come in already loaded (see `painel.service.ts`).
 */

export const ABAS_DO_PAINEL = [
  { chave: "em_atendimento", rotulo: "In Service" },
  { chave: "pausa", rotulo: "Paused" },
  { chave: "nao_iniciado", rotulo: "Not Started" },
  { chave: "espera", rotulo: "Waiting" },
  { chave: "inativo", rotulo: "Inactive" },
  { chave: "fechou_chat", rotulo: "Chat Closed" },
] as const;

export type AbaDoPainel = (typeof ABAS_DO_PAINEL)[number]["chave"];

/** How the row's time is read on screen. */
export type TipoDoTempo = "espera" | "parado" | "duracao";

export const TEMPO_DA_ABA: Record<AbaDoPainel, TipoDoTempo> = {
  em_atendimento: "parado",
  pausa: "espera",
  nao_iniciado: "espera",
  espera: "espera",
  inativo: "duracao",
  fechou_chat: "duracao",
};

export type SessaoDoPainel = {
  status: string;
  endKind: string | null;
  createdAt: Date;
  closedAt: Date | null;
  pausedAt: Date | null;
  lastClientMessageAt: Date | null;
  lastAttendantMessageAt: Date | null;
};

/** Closings where the customer simply stopped replying. */
const FINS_INATIVOS = new Set(["inatividade", "pausa_vencida", "abandono"]);

const POR_SITUACAO: { quando: (s: SessaoDoPainel) => boolean; aba: AbaDoPainel }[] = [
  { quando: (s) => s.status === "paused", aba: "pausa" },
  { quando: (s) => s.status === "bot" || s.status === "queued", aba: "espera" },
  // Assigned, but the agent has not written anything yet: it is the SAC "Not Started".
  { quando: (s) => s.status === "active" && s.lastAttendantMessageAt === null, aba: "nao_iniciado" },
  { quando: (s) => s.status === "active", aba: "em_atendimento" },
  { quando: (s) => s.status === "closed" && FINS_INATIVOS.has(s.endKind ?? ""), aba: "inativo" },
  { quando: (s) => s.status === "closed", aba: "fechou_chat" },
];

/** In which tab the conversation appears; `null` when it appears in none. */
export function classifyAbaDoPainel(sessao: SessaoDoPainel): AbaDoPainel | null {
  return POR_SITUACAO.find((regra) => regra.quando(sessao))?.aba ?? null;
}

const segundosEntre = (de: Date, ate: Date) => Math.max(0, Math.round((ate.getTime() - de.getTime()) / 1000));

/** Last message from either side; with no messages at all, the opening. */
export function readUltimaAtividade(sessao: SessaoDoPainel): Date {
  const mensagens = [sessao.lastClientMessageAt, sessao.lastAttendantMessageAt].filter((d): d is Date => d !== null);
  return mensagens.length ? new Date(Math.max(...mensagens.map((d) => d.getTime()))) : sessao.createdAt;
}

const INICIO_DO_TEMPO: Record<TipoDoTempo, (s: SessaoDoPainel) => Date> = {
  espera: (s) => s.pausedAt ?? s.createdAt,
  parado: readUltimaAtividade,
  duracao: (s) => s.createdAt,
};

/** Seconds the tab shows for that conversation. */
export function readTempoDaLinha(aba: AbaDoPainel, sessao: SessaoDoPainel, agora: Date): number {
  const tipo = TEMPO_DA_ABA[aba];
  const fim = tipo === "duracao" ? (sessao.closedAt ?? agora) : agora;
  return segundosEntre(INICIO_DO_TEMPO[tipo](sessao), fim);
}

/** How the customer appears in the "Contact" column: phone, email or the name. */
export function readContato(sessao: {
  clientPhone: string | null;
  clientEmail?: string | null;
  clientName: string | null;
}): string {
  return sessao.clientPhone?.trim() || sessao.clientEmail?.trim() || sessao.clientName?.trim() || "—";
}

export type AtendenteDoPainel = {
  id: string;
  name: string;
  conectado: boolean;
  invisivel: boolean;
  em_atendimento: number;
  aguardando: number;
};

export const SITUACOES_DO_ATENDENTE = ["online", "invisivel", "offline"] as const;
export type SituacaoDoAtendente = (typeof SITUACOES_DO_ATENDENTE)[number];

/**
 * Connected and visible is "online"; connected but hidden by the administrator
 * appears as "invisible" (they serve, but the queue does not pick them); the rest is
 * "offline".
 */
export const readSituacaoDoAtendente = (atendente: { conectado: boolean; invisivel: boolean }): SituacaoDoAtendente => {
  if (!atendente.conectado) return "offline";
  return atendente.invisivel ? "invisivel" : "online";
};

/**
 * The sidebar shows only who is in some support queue. Whoever has the action
 * to serve but is in no queue never receives a distributed conversation,
 * so their row only filled the TV with "Offline". It also applies to whoever is
 * online outside a queue.
 */
export function filterAtendentesEmFila<T extends { id: string }>(atendentes: T[], emFila: ReadonlySet<string>): T[] {
  return atendentes.filter((atendente) => emFila.has(atendente.id));
}

const PESO_DA_SITUACAO: Record<SituacaoDoAtendente, number> = { online: 0, invisivel: 1, offline: 2 };

/** Online first, then whoever has more conversations, then alphabetical order. */
export function sortAtendentes(atendentes: AtendenteDoPainel[]): AtendenteDoPainel[] {
  return atendentes.toSorted(
    (a, b) =>
      PESO_DA_SITUACAO[readSituacaoDoAtendente(a)] - PESO_DA_SITUACAO[readSituacaoDoAtendente(b)] ||
      b.em_atendimento - a.em_atendimento ||
      a.name.localeCompare(b.name, "pt-BR")
  );
}
