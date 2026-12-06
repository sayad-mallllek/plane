/**
 * Pure rules of the home page panel: series window, days without
 * activity, current month, ranking, each role's monthly metrics, the summary
 * of the person's systems, who can complete a task and the type of each activity
 * event. Nothing here touches the database (see `painel.dao.ts`).
 *
 * The DAY is the office's (@utils/prazo), not the process's: the API runs in UTC
 * and a ticket opened at 10pm still belongs to the day ending for whoever opened it.
 */
import {
  EProjectAction,
  canOwnOrAll,
  isTransitionAllowed,
  type EffectiveRole,
  type EtapaDaTransicao,
  type TransitionRule,
} from "@utils/permissions";
import { dataLocal, inicioDeHoje, inicioDoDia } from "@utils/prazo";

/** How many days each series period covers, ending today. */
export const PERIODOS_DA_SERIE = { semana: 7, mes: 30, trimestre: 90 } as const;

export type PeriodoDaSerie = keyof typeof PERIODOS_DA_SERIE;

export const isPeriodoDaSerie = (valor: unknown): valor is PeriodoDaSerie =>
  typeof valor === "string" && Object.hasOwn(PERIODOS_DA_SERIE, valor);

/** The period requested in the query; anything else becomes the week. */
export const readPeriodoDaSerie = (valor: unknown): PeriodoDaSerie => (isPeriodoDaSerie(valor) ? valor : "semana");

export type Janela = { inicio: Date; fim: Date };

export type JanelaDaSerie = Janela & { dias: string[] };

/** The N days ending today: from midnight of the first one until now. */
export function resolveJanelaDaSerie(periodo: PeriodoDaSerie, agora: Date): JanelaDaSerie {
  const quantos = PERIODOS_DA_SERIE[periodo];
  const dias = Array.from({ length: quantos }, (_, i) => dataLocal(inicioDeHoje(i - (quantos - 1), agora)));
  return { inicio: inicioDeHoje(1 - quantos, agora), fim: agora, dias };
}

/** From day 1 of the office's month until now. */
export function resolveMesCorrente(agora: Date): Janela {
  const [ano, mes] = dataLocal(agora).split("-").map(Number);
  return { inicio: inicioDoDia(ano!, mes!, 1), fim: agora };
}

export type ContagemPorDia = { dia: string; total: number };

export type PontoDaSerie = { data: string; abertos: number; encerrados: number };

const indexByDia = (linhas: ContagemPorDia[]) => new Map(linhas.map((l) => [l.dia, l.total]));

/** One point per day of the window; a day without activity comes out as zero, a day outside is dropped. */
export function fillSerie(dias: string[], abertos: ContagemPorDia[], encerrados: ContagemPorDia[]): PontoDaSerie[] {
  const porDiaAbertos = indexByDia(abertos);
  const porDiaEncerrados = indexByDia(encerrados);
  return dias.map((data) => ({
    data,
    abertos: porDiaAbertos.get(data) ?? 0,
    encerrados: porDiaEncerrados.get(data) ?? 0,
  }));
}

export type ContagemPorPessoa = { pessoaId: string; total: number };

export type PosicaoNoRanking = { posicao: number | null; total_pessoas: number };

/**
 * Position of whoever asks among the people who did something in the month (closed
 * or moved tickets, depending on the profile). A tie shares the position (1, 2, 2, 4);
 * whoever did nothing has no position.
 */
export function rankPosicao(contagens: ContagemPorPessoa[], pessoaId: string): PosicaoNoRanking {
  const comEncerrados = contagens.filter((c) => c.total > 0);
  const minha = comEncerrados.find((c) => c.pessoaId === pessoaId);
  const total_pessoas = comEncerrados.length;
  if (!minha) return { posicao: null, total_pessoas };
  return { posicao: 1 + comEncerrados.filter((c) => c.total > minha.total).length, total_pessoas };
}

export const TIPOS_DE_EVENTO = ["abertura", "etapa", "conclusao", "comentario", "solicitacao_atendida"] as const;

export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number];

type LinhaDaTrilha = { field: string | null; verb: string };

/** Per trail field: what it becomes on the panel. The group decides whether the stage is the completion. */
const TIPO_POR_CAMPO: Record<string, (linha: LinhaDaTrilha, grupoDaEtapa: string | null) => TipoDeEvento | null> = {
  issue: (linha) => (linha.verb === "created" ? "abertura" : null),
  state: (_, grupo) => (grupo === "completed" ? "conclusao" : "etapa"),
  solicitacao_atendida: () => "solicitacao_atendida",
};

/** Trail fields the panel reads; the rest (priority, labels...) stays on the ticket. */
export const CAMPOS_DA_ATIVIDADE = Object.keys(TIPO_POR_CAMPO);

export function classifyAtividade(linha: LinhaDaTrilha, grupoDaEtapa: string | null): TipoDeEvento | null {
  const strategy = linha.field && Object.hasOwn(TIPO_POR_CAMPO, linha.field) ? TIPO_POR_CAMPO[linha.field] : undefined;
  return strategy?.(linha, grupoDaEtapa) ?? null;
}

/** Merges the sources (trail and comments) from newest to oldest. */
export function mergeEventos<T extends { criado_em: string }>(fontes: T[][], limite: number): T[] {
  return fontes
    .flat()
    .toSorted((a, b) => b.criado_em.localeCompare(a.criado_em))
    .slice(0, limite);
}

export type SistemaDaPessoa = { id: string; name: string; identifier: string };

export type ResumoDosSistemas = { texto: string | null; etiquetas: SistemaDaPessoa[]; restantes: number };

const MAXIMO_DE_SISTEMAS_LISTADOS = 8;
const ETIQUETAS_DE_SISTEMA = 6;

/** One link per system: the database accepts the same link repeated (uniqueness includes `deleted_at`). */
export const uniqueSistemas = (sistemas: SistemaDaPessoa[]): SistemaDaPessoa[] => [
  ...new Map(sistemas.map((s) => [s.id, s])).values(),
];

type RegraDoResumo = {
  isDoCaso: (quantos: number, ativosNoEspaco: number) => boolean;
  build: (unicos: SistemaDaPessoa[]) => ResumoDosSistemas;
};

/** The first match decides: all systems, many systems, or the short list. */
const REGRAS_DO_RESUMO: RegraDoResumo[] = [
  {
    isDoCaso: (quantos, ativos) => quantos > 0 && quantos >= ativos,
    build: (unicos) => ({ texto: `All systems (${unicos.length})`, etiquetas: [], restantes: 0 }),
  },
  {
    isDoCaso: (quantos) => quantos > MAXIMO_DE_SISTEMAS_LISTADOS,
    build: (unicos) => ({ texto: `${unicos.length} systems`, etiquetas: [], restantes: 0 }),
  },
  {
    isDoCaso: () => true,
    build: (unicos) => ({
      texto: null,
      etiquetas: unicos.slice(0, ETIQUETAS_DE_SISTEMA),
      restantes: Math.max(unicos.length - ETIQUETAS_DE_SISTEMA, 0),
    }),
  },
];

/** "Systems the person works on": no repeats, and summarized when the list would not fit on the card. */
export function summarizeSistemas(sistemas: SistemaDaPessoa[], ativosNoEspaco: number): ResumoDosSistemas {
  const unicos = uniqueSistemas(sistemas);
  const regra = REGRAS_DO_RESUMO.find((r) => r.isDoCaso(unicos.length, ativosNoEspaco)) as RegraDoResumo;
  return regra.build(unicos);
}

/** Marker for a missing value on the numbers card. */
export const SEM_VALOR = "–";

const DECIMAL = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

type RegraDaDuracao = { isDaFaixa: (horas: number) => boolean; format: (horas: number) => string };

const REGRAS_DA_DURACAO: RegraDaDuracao[] = [
  { isDaFaixa: (h) => h < 1, format: () => "< 1 h" },
  { isDaFaixa: (h) => h < 48, format: (h) => `${Math.round(h)} h` },
  { isDaFaixa: () => true, format: (h) => `${DECIMAL.format(h / 24)} days` },
];

/** Up to two days in hours; beyond that in days, with one decimal. */
export function formatDuracao(horas: number | null): string {
  if (horas === null) return SEM_VALOR;
  return (REGRAS_DA_DURACAO.find((r) => r.isDaFaixa(horas)) as RegraDaDuracao).format(horas);
}

export type MetricaDoMes = { rotulo: string; valor: string; complemento: string | null };

const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

const buildRanking = ({ posicao, total_pessoas }: PosicaoNoRanking, semPosicao: string): MetricaDoMes =>
  posicao === null
    ? { rotulo: "Ranking", valor: SEM_VALOR, complemento: semPosicao }
    : { rotulo: "Ranking", valor: `#${posicao}`, complemento: `of ${plural(total_pessoas, "person", "people")}` };

export type NumerosDeEncerramento = {
  encerrados: number;
  em_aberto: number;
  horas: number | null;
  ranking: PosicaoNoRanking;
};

export const buildMetricasDeEncerramento = (n: NumerosDeEncerramento): MetricaDoMes[] => [
  { rotulo: "Closed", valor: String(n.encerrados), complemento: "this month" },
  { rotulo: "Em aberto", valor: String(n.em_aberto), complemento: "with you" },
  { rotulo: "Avg. time", valor: formatDuracao(n.horas), complemento: "to close" },
  buildRanking(n.ranking, "none closed this month"),
];

export type NumerosDeMovimentacao = {
  movimentados: number;
  comentarios: number;
  em_aberto: number;
  ranking: PosicaoNoRanking;
};

export const buildMetricasDeMovimentacao = (n: NumerosDeMovimentacao): MetricaDoMes[] => [
  { rotulo: "Moved", valor: String(n.movimentados), complemento: "this month" },
  { rotulo: "Comments", valor: String(n.comentarios), complemento: "this month" },
  { rotulo: "Em aberto", valor: String(n.em_aberto), complemento: "with you" },
  buildRanking(n.ranking, "no moves this month"),
];

export type PerfilDeMetricas = "encerramento" | "movimentacao";

/**
 * Quality, Service and Viewer do not close tickets day to day: their
 * month is measured by what they move (stage changed or comment). Showing
 * "Closed: 0" to someone who does not close is noise. A role created in the UI gets the
 * default, which is to measure by what it closes.
 */
const PERFIL_POR_PAPEL: Record<string, PerfilDeMetricas> = {
  qualidade: "movimentacao",
  atendimento: "movimentacao",
  guest: "movimentacao",
};

export const readPerfilDeMetricas = (papel: string): PerfilDeMetricas =>
  Object.hasOwn(PERFIL_POR_PAPEL, papel) ? (PERFIL_POR_PAPEL[papel] as PerfilDeMetricas) : "encerramento";

export type TarefaParaConcluir = { de: EtapaDaTransicao; para: EtapaDaTransicao | null; isAutor: boolean };

/**
 * The complete checkbox only appears for whoever the board would let move the ticket
 * to the completion stage: being able to edit the ticket (all or own) and the
 * transition being allowed for the role. Same rules as the ticket PATCH.
 */
export function isConcluivel(
  funcao: EffectiveRole | null,
  regras: TransitionRule[],
  tarefa: TarefaParaConcluir
): boolean {
  if (!funcao || !tarefa.para) return false;
  return (
    canOwnOrAll(funcao, tarefa.isAutor, EProjectAction.ISSUE_EDIT_OWN, EProjectAction.ISSUE_EDIT_ALL) &&
    isTransitionAllowed(funcao, regras, tarefa.de, tarefa.para)
  );
}
