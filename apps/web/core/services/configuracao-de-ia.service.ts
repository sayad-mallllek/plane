/**
 * AI requirements configuration per workspace — key
 * `ia_requisitos` of the `WorkspaceSetting` table. Contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * Two sides use this file: whoever **consumes** the feature (ghost text,
 * analysis on save) and the workspace settings screen, which also **writes**.
 *
 * Reading rejects when the server does not respond, and that is on purpose: whoever
 * consumes falls back to the contract default through the hook (`useConfiguracaoDeIa`, which
 * returns `configuracao` already with the default), and whoever administers needs the
 * difference between "it is like this" and "I could not read it" — otherwise the screen shows the
 * defaults as if they were what is saved and the next save erases what
 * was there.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

/**
 * - `avisar` — shows the analysis and lets you save anyway (the default).
 * - `exigir` — below the minimum, saving is blocked.
 * - `silencioso` — analyzes and stores, without interrupting.
 */
export type TModoDeAnalise = "avisar" | "exigir" | "silencioso";

export type TConfiguracaoDeIa = {
  /** The ghost text while typing. */
  fantasma_ativo: boolean;
  /** The analysis on save. */
  analise_ativa: boolean;
  analise_em_comentarios: boolean;
  modo: TModoDeAnalise;
  /** Only used in `exigir` mode. */
  minimo_aceitacao: number;
  /** The % meter in the modal. */
  mostrar_indicador: boolean;
};

/** What the server returns: the workspace configuration plus the service state. */
export type TConfiguracaoDeIaLida = TConfiguracaoDeIa & {
  /**
   * `false` when the server has no AI provider configured. The options
   * still save, but none of them has any effect in that state — the settings
   * screen warns before anyone goes looking for the effect.
   */
  ia_disponivel: boolean;
};

export const CONFIGURACAO_DE_IA_PADRAO: TConfiguracaoDeIa = {
  fantasma_ativo: true,
  analise_ativa: true,
  analise_em_comentarios: true,
  modo: "avisar",
  minimo_aceitacao: 70,
  mostrar_indicador: true,
};

export const MODOS_DE_ANALISE: TModoDeAnalise[] = ["avisar", "exigir", "silencioso"];

export const MINIMO_ACEITACAO_MINIMO = 0;
export const MINIMO_ACEITACAO_MAXIMO = 100;

const MODOS = MODOS_DE_ANALISE;

const lerBooleano = (valor: unknown, padrao: boolean): boolean => (typeof valor === "boolean" ? valor : padrao);

/** An unknown mode becomes `avisar`: the mode that never gets in anyone's way. */
const lerModo = (valor: unknown): TModoDeAnalise =>
  MODOS.find((modo) => modo === valor) ?? CONFIGURACAO_DE_IA_PADRAO.modo;

const lerMinimo = (valor: unknown): number => {
  const bruto = Number(valor);
  if (!Number.isFinite(bruto)) return CONFIGURACAO_DE_IA_PADRAO.minimo_aceitacao;
  return Math.min(Math.max(Math.round(bruto), MINIMO_ACEITACAO_MINIMO), MINIMO_ACEITACAO_MAXIMO);
};

const normalizar = (dados: any): TConfiguracaoDeIa => ({
  fantasma_ativo: lerBooleano(dados?.fantasma_ativo, CONFIGURACAO_DE_IA_PADRAO.fantasma_ativo),
  analise_ativa: lerBooleano(dados?.analise_ativa, CONFIGURACAO_DE_IA_PADRAO.analise_ativa),
  analise_em_comentarios: lerBooleano(
    dados?.analise_em_comentarios,
    CONFIGURACAO_DE_IA_PADRAO.analise_em_comentarios
  ),
  modo: lerModo(dados?.modo),
  minimo_aceitacao: lerMinimo(dados?.minimo_aceitacao),
  mostrar_indicador: lerBooleano(dados?.mostrar_indicador, CONFIGURACAO_DE_IA_PADRAO.mostrar_indicador),
});

/**
 * When in doubt, the AI is available: saying "no AI configured" without certainty
 * scares needlessly, and the consumer's path already degrades on its own.
 */
const normalizarLida = (dados: any): TConfiguracaoDeIaLida => ({
  ...normalizar(dados),
  ia_disponivel: lerBooleano(dados?.ia_disponivel, true),
});

/** Single path of the resource: if the backend renames it, it changes only here. */
const CAMINHO = (workspaceSlug: string) => `/api/workspaces/${workspaceSlug}/ia/configuracao/`;

export class ConfiguracaoDeIaService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  /** Read for any workspace member. */
  async ler(workspaceSlug: string): Promise<TConfiguracaoDeIaLida> {
    return this.get(CAMINHO(workspaceSlug))
      .then((res) => normalizarLida(res?.data))
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  /** Partial write — workspace admin only. The server merges with what is saved. */
  async salvar(workspaceSlug: string, valores: Partial<TConfiguracaoDeIa>): Promise<TConfiguracaoDeIaLida> {
    return this.patch(CAMINHO(workspaceSlug), valores)
      .then((res) => normalizarLida(res?.data))
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}

const configuracaoDeIaService = new ConfiguracaoDeIaService();
export default configuracaoDeIaService;
