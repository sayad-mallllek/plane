/**
 * Ticket analysis at save time — Part 2 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * Ghost text helps while writing; this route closes the loop on
 * save: it runs the whole acceptance checklist, applies the class rules and the
 * five whys, and returns a score, what is missing and what can be improved.
 *
 * The same golden rule as its sibling `sugestao-de-requisito.service` applies here:
 * **failed, stayed silent**. Route down, 404, timeout or a strange response
 * return `SEM_ANALISE` — `null` score, empty lists — and the caller carries on with
 * the save. The AI never prevents work, not even in `exigir` mode.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";
import type { TContextoDeRequisito, TItemFaltante } from "@/services/sugestao-de-requisito.service";

/** The whole ticket (title + description) or an isolated comment. */
export type TCampoDeAnalise = "chamado" | "comentario";

/** A block of the Aula 18-3 acceptance checklist, with what is still missing in it. */
export type TBlocoDeAceitacao = {
  bloco: string;
  percentual: number;
  faltando: string[];
};

export type TAnaliseDeChamado = {
  /**
   * 0–100, computed by the deterministic checklist on the model side.
   * `null` when the AI gave no score — and **with no score nobody is blocked**.
   */
  aceitacao: number | null;
  blocos: TBlocoDeAceitacao[];
  /** Five whys; only filled in when the root cause is not clear. */
  porques: string[];
  feedback: string;
  /** Excerpts ready to paste into the ticket. */
  sugestoes: string[];
};

export type TPedidoDeAnalise = {
  campo: TCampoDeAnalise;
  /**
   * One of the two is required — the route checks permission against the project.
   * When opening a ticket we have the `project_id`; on a comment, the
   * `issue_id` (the backend deduces the project).
   */
  project_id?: string;
  issue_id?: string;
  titulo?: string;
  descricao?: string;
  comentario?: string;
  tipo?: string | null;
  entity_id?: string | null;
  /** What the screen already knows; the server uses it as a fallback. */
  contexto: TContextoDeRequisito;
};

/** Neutral response: no score, no blocks, nothing to say. */
export const SEM_ANALISE: TAnaliseDeChamado = {
  aceitacao: null,
  blocos: [],
  porques: [],
  feedback: "",
  sugestoes: [],
};

/**
 * Wait ceiling. The one waiting is the save button, so the number cannot be
 * generous: the analysis runs the whole checklist (slower than the ghost's
 * 2.2 s suggestion), but beyond that it is better to give up and save.
 */
const TEMPO_LIMITE_MS = 10000;

const lerTexto = (valor: unknown): string => (typeof valor === "string" ? valor : "");

const lerListaDeTextos = (valor: unknown): string[] =>
  Array.isArray(valor) ? valor.map(lerTexto).filter((linha) => linha.trim().length > 0) : [];

/** Outside 0–100 (or absent) is the same as "the AI gave no score". */
const lerNota = (dados: any): number | null => {
  const bruto = Number(dados?.aceitacao ?? dados?.acceptance);
  if (!Number.isFinite(bruto)) return null;
  return Math.min(Math.max(Math.round(bruto), 0), 100);
};

const lerBlocos = (dados: any): TBlocoDeAceitacao[] => {
  const bruto = dados?.blocos ?? dados?.blocks;
  if (!Array.isArray(bruto)) return [];
  return bruto
    .map((linha: any) => ({
      bloco: lerTexto(linha?.bloco ?? linha?.block),
      percentual: Math.min(Math.max(Math.round(Number(linha?.percentual ?? linha?.percentage) || 0), 0), 100),
      faltando: lerListaDeTextos(linha?.faltando ?? linha?.missing),
    }))
    .filter((linha: TBlocoDeAceitacao) => linha.bloco.length > 0);
};

const normalizar = (dados: any): TAnaliseDeChamado => ({
  aceitacao: lerNota(dados),
  blocos: lerBlocos(dados),
  porques: lerListaDeTextos(dados?.porques ?? dados?.whys),
  feedback: lerTexto(dados?.feedback),
  sugestoes: lerListaDeTextos(dados?.sugestoes ?? dados?.suggestions),
});

/**
 * Flattens the failed blocks into the same shape the ghost text checklist
 * already uses, so the `ItensFaltantes` component serves both.
 */
export const itensFaltantesDosBlocos = (blocos: TBlocoDeAceitacao[]): TItemFaltante[] =>
  blocos.flatMap((bloco) => bloco.faltando.map((item) => ({ bloco: bloco.bloco, item })));

/**
 * An analysis with no score, no pending items and no words is one not worth
 * interrupting anyone for: in those cases the save goes straight through.
 */
export const temAlgoADizer = (analise: TAnaliseDeChamado): boolean =>
  itensFaltantesDosBlocos(analise.blocos).length > 0 ||
  analise.porques.length > 0 ||
  analise.sugestoes.length > 0 ||
  analise.feedback.trim().length > 0 ||
  (analise.aceitacao !== null && analise.aceitacao < 100);

export class AnaliseDeChamadoService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async analisar(workspaceSlug: string, pedido: TPedidoDeAnalise): Promise<TAnaliseDeChamado> {
    return this.post(`/api/workspaces/${workspaceSlug}/ia/analise-de-chamado/`, pedido, {
      timeout: TEMPO_LIMITE_MS,
    })
      .then((res) => normalizar(res?.data))
      .catch(() => SEM_ANALISE);
  }
}

const analiseDeChamadoService = new AnaliseDeChamadoService();
export default analiseDeChamadoService;
