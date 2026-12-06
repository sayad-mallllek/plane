/**
 * Vocabulary for the requirements-gathering AI.
 *
 * The request and response format is the one in the contract
 * (`.claude/CONTRATO_IA_REQUISITOS.md`) — the same one the route exposes to the frontend
 * and the same one the native provider (`aviao`) speaks. The other providers
 * translate to/from this shape; nothing outside `provedores/` knows the protocol
 * of any of them.
 */

export type CampoIa = "titulo" | "descricao" | "comentario";

export type AnexoIa = {nome: string; texto_extraido: string};

/**
 * The ticket surrounding the text.
 *
 * `tipo`, `entidade`, `prioridade` and `prazo` are the **structured fields** of the
 * open-ticket modal: in this product they are selectors, not paragraphs. The
 * Lesson 18-3 checklist is a paper list and demands all four from the text —
 * demanding from the text what is already filled in the adjacent field means asking to type
 * twice and lowering the score of a correct ticket. They travel filled in
 * so the service counts the item as satisfied; `null` means truly absent.
 */
export type ContextoIa = {
  tipo: string | null;
  projeto: string | null;
  entidade: string | null;
  /** Label in Portuguese (`Urgente`, `Alta`, `Média`, `Baixa`, `Nenhum`). */
  prioridade: string | null;
  /** The ticket's due date (`target_date`), in ISO 8601. */
  prazo: string | null;
  titulo?: string;
  descricao?: string;
  comentarios: string[];
  anexos: AnexoIa[];
};

export type PedidoIa = {
  campo: CampoIa;
  texto_atual: string;
  cursor: number;
  contexto: ContextoIa;
};

/** Item of the 8-block Lesson 18-3 checklist that the ticket does not yet meet. */
export type ItemFaltando = {bloco: string; item: string};

export type RespostaIa = {
  sugestao: string;
  faltando: ItemFaltando[];
  confianca: number;
};

/** What the route returns when there is nothing useful to say — always with 200. */
export const RESPOSTA_VAZIA: RespostaIa = {sugestao: "", faltando: [], confianca: 0};

// ── Analysis on save (Part 2 of the contract) ──────────────────────────────────

/** What is being saved: the whole ticket or just a comment. */
export type CampoAnalise = "chamado" | "comentario";

export type PedidoAnalise = {
  campo: CampoAnalise;
  titulo: string;
  descricao: string;
  comentario: string;
  contexto: ContextoIa;
};

/** One of the 8 blocks of the acceptance checklist (Part 9 of Lesson 18-3). */
export type BlocoDaAnalise = {bloco: string; percentual: number; faltando: string[]};

/**
 * The analysis result, as the frontend consumes it.
 *
 * `aceitacao` is `null` — not `0` — when **there was no score**: AI turned off,
 * down, errored, too slow, or a response that could not be used.
 * The difference is the most important rule of the contract: the screen decides
 * whether to block, based on the score that ARRIVED. With no score, it does not block, not even in
 * `exigir` mode — blocking the save because a service is down would be worse than not
 * having the feature. `analisado` says the same thing explicitly, so the screen does not
 * need to tell `null` from `0` in an `if`.
 */
export type RespostaAnalise = {
  aceitacao: number | null;
  blocos: BlocoDaAnalise[];
  porques: string[];
  feedback: string;
  sugestoes: string[];
};

/** Analysis that did not happen. Always with 200 — the AI never stops anyone from working. */
export const ANALISE_VAZIA: RespostaAnalise = {
  aceitacao: null,
  blocos: [],
  porques: [],
  feedback: "",
  sugestoes: [],
};

// ── Improve the text (the "Improve with AI" button) ─────────────────────────────

/** What is being improved: the ticket description or a comment. */
export type CampoMelhoria = "descricao" | "comentario";

/**
 * The text goes back and forth as HTML because that is what the editor produces and consumes. The
 * service knows how to improve it as a requirement: from here only the text and the context go out,
 * no methodology — in the native format it lives in the model.
 */
export type PedidoMelhoria = {
  texto: string;
  campo: CampoMelhoria;
  contexto: ContextoIa;
};

/**
 * Suspicions from the service's guard: parts of the original that may have gone missing from
 * the proposal (`perdidos`) and parts of the proposal that may not come from the original
 * (`inventados`).
 *
 * They **inform, not veto** (Part 3 of the contract). Vetoing was the defect
 * being fixed: the guard read the numbers `1.`, `2.`, `3.` of the template's own
 * lists as fabricated data and returned the text untouched with a success
 * notice. Whoever wrote the text decides what to do with the suspicion.
 */
export type AvisosDaMelhoria = {perdidos: string[]; inventados: string[]};

/**
 * The checklist score before and after the proposal — **a reference, not a verdict**.
 * Neither number decides whether the proposal is worth it: it is always delivered.
 *
 * Each side is `null` when the service did not send that number, and the whole
 * object is `null` when it sent neither. Absence is absence: the screen knows
 * not to draw the gauge, and nobody needs to tell that apart from a zero.
 */
export type AceitacaoDaMelhoria = {antes: number | null; depois: number | null};

/**
 * The AI's proposal, as the diff screen consumes it.
 *
 * `mudou` distinguishes "here is the proposal" from "I produced nothing" — and that is all
 * it means. It is not a quality judgment nor permission to apply:
 * the author decides, seeing their text and the AI's side by side.
 */
export type RespostaMelhoria = {
  texto: string;
  mudou: boolean;
  avisos: AvisosDaMelhoria;
  aceitacao: AceitacaoDaMelhoria | null;
  /**
   * Why there was no proposal, in the service's words. Empty when there was — and
   * also when the service cannot explain, in which case the route's fallback
   * sentence applies. The case that brought this field: a document too large for the model's
   * context, which is refused with the size and the limit instead of becoming a
   * proposal written over half the text.
   */
  detail: string;
};

/** No suspicion at all — and always a new object, so nobody mutates the neighbor. */
export function semAvisos(): AvisosDaMelhoria {
  return {perdidos: [], inventados: []};
}

/** Improvement that did not happen: the caller decides what to tell whoever clicked. */
export const MELHORIA_VAZIA: RespostaMelhoria = {
  texto: "",
  mudou: false,
  avisos: semAvisos(),
  aceitacao: null,
  detail: "",
};

/**
 * An AI provider. One implementation per protocol format; the factory in
 * `provedores/index.ts` resolves which one to use by the name coming from the configuration.
 *
 * None of the three methods **throws**: a service that is down, a strange response or
 * a timeout become an empty response, because writing a ticket cannot
 * depend on the AI being up.
 */
export interface ProvedorDeIa {
  readonly formato: string;
  sugerir(pedido: PedidoIa): Promise<RespostaIa>;
  analisar(pedido: PedidoAnalise): Promise<RespostaAnalise>;
  melhorar(pedido: PedidoMelhoria): Promise<RespostaMelhoria>;
}

const CAMPOS_VALIDOS: CampoIa[] = ["titulo", "descricao", "comentario"];

export function normalizarCampo(valor: unknown): CampoIa | null {
  return CAMPOS_VALIDOS.find((c) => c === valor) ?? null;
}

const CAMPOS_DE_ANALISE: CampoAnalise[] = ["chamado", "comentario"];

export function normalizarCampoDeAnalise(valor: unknown): CampoAnalise | null {
  return CAMPOS_DE_ANALISE.find((c) => c === valor) ?? null;
}

const CAMPOS_DE_MELHORIA: CampoMelhoria[] = ["descricao", "comentario"];

/**
 * The "Improve with AI" button exists in both places and the screen does not yet say which
 * one the click came from. Without that information the most common and safest
 * case applies — the comment box —, which only adds context to the request.
 */
export function normalizarCampoDeMelhoria(valor: unknown): CampoMelhoria {
  return CAMPOS_DE_MELHORIA.find((c) => c === valor) ?? "comentario";
}
