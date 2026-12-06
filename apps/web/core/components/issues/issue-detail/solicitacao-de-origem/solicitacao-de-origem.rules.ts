/**
 * Screen rules for the ticket's originating request ("Request" row of the
 * properties). The data comes ready in the ticket GET (`solicitacao`).
 */
import type { TOrigemDaSolicitacao, TSolicitacaoDoChamado } from "@plane/types";

export const ROTULO_DA_ORIGEM: Record<TOrigemDaSolicitacao, string> = {
  chat: "Chat",
  portal: "Customer portal",
  app: "App",
};

export const hasSolicitacaoDeOrigem = (chamado: { solicitacao?: TSolicitacaoDoChamado | null }): boolean =>
  !!chamado.solicitacao;

export const getAvisoDoTextoOriginal = (solicitacao: Pick<TSolicitacaoDoChamado, "is_texto_atual">): string | null =>
  solicitacao.is_texto_atual ? "No earlier edits. This is the current text." : null;

const ROTULO_DA_PRIORIDADE: Record<string, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

export const getRotuloDaPrioridade = (prioridade: string): string => ROTULO_DA_PRIORIDADE[prioridade] ?? prioridade;
