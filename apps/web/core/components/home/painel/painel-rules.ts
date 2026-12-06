/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Pure rules of the home panel: due-date groups, relative due dates and times, and
 * event text. Monthly metrics and the systems summary come ready from the API. All in en-US and in the time zone of the viewer.
 */
import { differenceInCalendarDays, endOfWeek } from "date-fns";
import type {
  TChamadoDoPainel,
  TEventoDaHome,
  TPeriodoDoPainel,
  TTarefaDaHome,
  TTipoDeEvento,
} from "@/services/home-painel.service";

export const PERIODOS_DO_PAINEL: { valor: TPeriodoDoPainel; rotulo: string }[] = [
  { valor: "semana", rotulo: "Week" },
  { valor: "mes", rotulo: "Month" },
  { valor: "trimestre", rotulo: "Quarter" },
];

export type TChaveDoPrazo = "hoje" | "amanha" | "esta_semana" | "depois" | "atrasados";

export type TGrupoDePrazo = { chave: TChaveDoPrazo; rotulo: string; tarefas: TTarefaDaHome[] };

type TRegraDoPrazo = { chave: TChaveDoPrazo; rotulo: string; isDoGrupo: (prazo: Date, agora: Date) => boolean };

/**
 * Evaluated in this order, the first that matches takes the task. "Overdue" comes
 * first because what was due earlier today is no longer "Today".
 */
const REGRAS_DO_PRAZO: TRegraDoPrazo[] = [
  { chave: "atrasados", rotulo: "Overdue", isDoGrupo: (prazo, agora) => prazo < agora },
  { chave: "hoje", rotulo: "Today", isDoGrupo: (prazo, agora) => differenceInCalendarDays(prazo, agora) === 0 },
  { chave: "amanha", rotulo: "Tomorrow", isDoGrupo: (prazo, agora) => differenceInCalendarDays(prazo, agora) === 1 },
  {
    chave: "esta_semana",
    rotulo: "This week",
    isDoGrupo: (prazo, agora) => prazo <= endOfWeek(agora, { weekStartsOn: 1 }),
  },
  { chave: "depois", rotulo: "Later", isDoGrupo: () => true },
];

/** Order in which the groups appear on screen. */
const ORDEM_DOS_GRUPOS: TChaveDoPrazo[] = ["hoje", "amanha", "esta_semana", "depois", "atrasados"];

const readRegraDoPrazo = (prazo: Date, agora: Date) =>
  REGRAS_DO_PRAZO.find((regra) => regra.isDoGrupo(prazo, agora)) as TRegraDoPrazo;

export function groupTarefasPorPrazo(tarefas: TTarefaDaHome[], agora: Date): TGrupoDePrazo[] {
  const porChave = new Map<TChaveDoPrazo, TGrupoDePrazo>();
  for (const tarefa of tarefas) {
    if (!tarefa.target_date) continue;
    const regra = readRegraDoPrazo(new Date(tarefa.target_date), agora);
    const grupo = porChave.get(regra.chave) ?? { chave: regra.chave, rotulo: regra.rotulo, tarefas: [] };
    grupo.tarefas.push(tarefa);
    porChave.set(regra.chave, grupo);
  }
  return ORDEM_DOS_GRUPOS.flatMap((chave) => porChave.get(chave) ?? []);
}

const RELATIVO_CURTO = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
const RELATIVO_NUMERICO = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });

/** "today", "tomorrow" and "yesterday" spelled out; the rest as a number ("in 5 days", "2 days ago"). */
const formatDias = (dias: number) =>
  Math.abs(dias) <= 1 ? RELATIVO_CURTO.format(dias, "day") : RELATIVO_NUMERICO.format(dias, "day");

export const formatPrazoRelativo = (prazo: string, agora: Date) =>
  formatDias(differenceInCalendarDays(new Date(prazo), agora));

const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;
const DIA_MS = 24 * HORA_MS;

const DATA_CURTA = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short" });

type TRegraDoTempo = {
  isDaFaixa: (instante: Date, agora: Date) => boolean;
  format: (instante: Date, agora: Date) => string;
};

const decorrido = (instante: Date, agora: Date) => agora.getTime() - instante.getTime();

/** The first matching band decides the text. */
const REGRAS_DO_TEMPO: TRegraDoTempo[] = [
  { isDaFaixa: (i, a) => decorrido(i, a) < MINUTO_MS, format: () => "just now" },
  {
    isDaFaixa: (i, a) => decorrido(i, a) < HORA_MS,
    format: (i, a) => RELATIVO_NUMERICO.format(-Math.floor(decorrido(i, a) / MINUTO_MS), "minute"),
  },
  {
    isDaFaixa: (i, a) => decorrido(i, a) < DIA_MS && differenceInCalendarDays(a, i) === 0,
    format: (i, a) => RELATIVO_NUMERICO.format(-Math.floor(decorrido(i, a) / HORA_MS), "hour"),
  },
  {
    isDaFaixa: (i, a) => differenceInCalendarDays(a, i) < 7,
    format: (i, a) => formatDias(-differenceInCalendarDays(a, i)),
  },
  { isDaFaixa: () => true, format: (i) => DATA_CURTA.format(i) },
];

export function formatTempoRelativo(instante: string, agora: Date): string {
  const quando = new Date(instante);
  const regra = REGRAS_DO_TEMPO.find((r) => r.isDaFaixa(quando, agora)) as TRegraDoTempo;
  return regra.format(quando, agora);
}

/** The annual number; without it, the system identifier with the sequence number. */
export const readReferenciaDoChamado = (chamado: TChamadoDoPainel) =>
  chamado.numero ?? `${chamado.project_identifier}-${chamado.sequence_id}`;

export type TTextoDoEvento = { acao: string; referencia: string; complemento: string | null };

/** The verb for each event type; the ticket comes after, as a link. */
const TEXTO_POR_TIPO: Record<TTipoDeEvento, { acao: string; complemento: (e: TEventoDaHome) => string | null }> = {
  abertura: { acao: "Opened the ticket", complemento: () => null },
  etapa: { acao: "Moved the ticket", complemento: (e) => (e.etapa ? `to ${e.etapa}` : null) },
  conclusao: { acao: "Completed the ticket", complemento: () => null },
  comentario: { acao: "Commented on the ticket", complemento: () => null },
  solicitacao_atendida: { acao: "Handled the request for the ticket", complemento: () => null },
};

export function buildTextoDoEvento(evento: TEventoDaHome): TTextoDoEvento {
  const texto = TEXTO_POR_TIPO[evento.tipo];
  return {
    acao: texto.acao,
    referencia: readReferenciaDoChamado(evento.chamado),
    complemento: texto.complemento(evento),
  };
}

export const readTextoDoEvento = (evento: TEventoDaHome) => {
  const { acao, referencia, complemento } = buildTextoDoEvento(evento);
  return [acao, referencia, complemento].filter(Boolean).join(" ");
};

/** Marker for a missing value in the numbers card. */
export const SEM_VALOR = "–";

/** "2026-09-07" → "07/09". The date already comes in the office day; it does not go through `Date`. */
export const formatDiaDoEixo = (data: string) => {
  const [, mes, dia] = data.split("-");
  return `${dia}/${mes}`;
};

const DATA_LONGA = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });

/** "March 12, 2024". */
export const formatDataLonga = (instante: string) => DATA_LONGA.format(new Date(instante));

type TEventoEmTempoReal = { entity: string; actor?: string | null };

/** Which real-time channel events affect the panel of the person looking. */
const EVENTOS_DO_PAINEL: Record<string, (evento: TEventoEmTempoReal, userId: string) => boolean> = {
  issue: () => true,
  comment: (evento, userId) => evento.actor === userId,
};

export const isEventoDoPainel = (evento: TEventoEmTempoReal, userId: string) =>
  Object.hasOwn(EVENTOS_DO_PAINEL, evento.entity) && EVENTOS_DO_PAINEL[evento.entity](evento, userId);

type TResumoDoDia = { meus_atrasados: number; meus_vencem_hoje: number; meus_abertos: number };

const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

/** The first situation that applies becomes the sentence: overdue, then what is due today, then the total. */
const FRASES_DO_DIA: { isDoCaso: (r: TResumoDoDia) => boolean; frase: (r: TResumoDoDia) => string }[] = [
  {
    isDoCaso: (r) => r.meus_atrasados > 0,
    frase: (r) => plural(r.meus_atrasados, "ticket is overdue", "tickets are overdue"),
  },
  {
    isDoCaso: (r) => r.meus_vencem_hoje > 0,
    frase: (r) => plural(r.meus_vencem_hoje, "ticket due today", "tickets due today"),
  },
  {
    isDoCaso: (r) => r.meus_abertos > 0,
    frase: (r) => plural(r.meus_abertos, "open ticket assigned to you", "open tickets assigned to you"),
  },
  { isDoCaso: () => true, frase: () => "No open tickets assigned to you" },
];

/** A line of context next to the date, in the greeting at the top. */
export const buildResumoDoDia = (resumo: TResumoDoDia | undefined) =>
  resumo && FRASES_DO_DIA.find((caso) => caso.isDoCaso(resumo))?.frase(resumo);

/** "2026-09-07" → "Monday, September 7", for the tooltip. */
export const formatDiaPorExtenso = (data: string) => {
  const [ano, mes, dia] = data.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(ano, mes - 1, dia)
  );
};
