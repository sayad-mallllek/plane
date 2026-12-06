/**
 * IA de levantamento de requisitos — contrato em
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * The AI key never reaches the browser: whoever talks to the model is
 * `apps/api-ts`. Here there is only the call and the golden rule of the feature —
 * **failed, stayed silent**. Route down, 404, timeout or a
 * strange response return the neutral answer and the screen carries on as if the AI
 * did not exist.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

export type TCampoDeRequisito = "titulo" | "descricao" | "comentario";

/** Acceptance checklist item that the ticket does not yet meet. */
export type TItemFaltante = {
  bloco: string;
  item: string;
};

export type TSugestaoDeRequisito = {
  sugestao: string;
  faltando: TItemFaltante[];
};

export type TContextoDeRequisito = {
  projeto?: string;
  entidade?: string;
  titulo?: string;
  descricao?: string;
  comentarios?: string[];
  /**
   * Fields that in the modal are SELECTORS, not text. They go along so the checklist does not
   * demand from the description what the person already chose in the adjacent field. On creation
   * the ticket does not exist in the database yet, so it is the screen that supplies them.
   */
  prioridade?: string;
  prazo?: string;
};

export type TPedidoDeSugestao = {
  campo: TCampoDeRequisito;
  /**
   * One of the two is required — the route checks permission against the project,
   * and without it responds 400. When opening a ticket we have
   * `project_id`; on a comment, `issue_id` (the backend deduces the project).
   */
  project_id?: string;
  issue_id?: string;
  texto_atual: string;
  cursor: number;
  tipo?: string | null;
  entity_id?: string | null;
  /** What the screen already knows; the server uses it as a fallback. */
  contexto: TContextoDeRequisito;
};

/** Resposta neutra: nada de fantasma, nada de checklist. */
export const SEM_SUGESTAO: TSugestaoDeRequisito = { sugestao: "", faltando: [] };

/**
 * Latency ceiling. The contract gives the model 2 s; beyond that the ghost
 * arrives after the writer's train of thought and only gets in the way.
 */
// Measured on the local model: title ~1.0 s, comment ~1.5 s, description ~2.2 s
// (up to 2.7 s), and the attachment OCR adds before that. With 2.5 s the description — which is
// the most useful suggestion — was lost half the time. It must be greater than the
// server ceiling, otherwise the one giving up is always the browser.
const TEMPO_LIMITE_MS = 6000;

const lerTexto = (valor: unknown): string => (typeof valor === "string" ? valor : "");

// The official spelling of the response is `suggestion`/`missing`, like the rest of the
// Plane API; `sugestao`/`faltando` belong to the AI service, which is another boundary. The
// backend still returns both pairs, so we read both — the outer one first.
const lerSugestao = (dados: any): string => lerTexto(dados?.suggestion ?? dados?.sugestao);

const lerFaltando = (dados: any): TItemFaltante[] => {
  const bruto = dados?.missing ?? dados?.faltando;
  if (!Array.isArray(bruto)) return [];
  return bruto
    .map((linha: any) => ({
      bloco: lerTexto(linha?.block ?? linha?.bloco),
      item: lerTexto(linha?.item),
    }))
    .filter((linha: TItemFaltante) => linha.item.length > 0);
};

const normalizar = (dados: any): TSugestaoDeRequisito => ({
  sugestao: lerSugestao(dados),
  faltando: lerFaltando(dados),
});

export class SugestaoDeRequisitoService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async sugerir(workspaceSlug: string, pedido: TPedidoDeSugestao): Promise<TSugestaoDeRequisito> {
    return this.post(`/api/workspaces/${workspaceSlug}/ia/sugestao-de-requisito/`, pedido, {
      timeout: TEMPO_LIMITE_MS,
    })
      .then((res) => normalizar(res?.data))
      .catch(() => SEM_SUGESTAO);
  }
}

const sugestaoDeRequisitoService = new SugestaoDeRequisitoService();
export default sugestaoDeRequisitoService;
