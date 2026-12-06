/**
 * Ticket movement service: applies the comment rule before
 * changing the stage (`movimentacao.rules.ts`) on one or several tickets. The caller
 * passes only the tickets that actually CHANGE stage, and the person's effective role
 * in the ticket's system (already with per-person exceptions): it decides whether
 * the obligation applies.
 *
 * A recusa sai como erro do campo `state_id`: o tratador global devolve
 * `{ detail, errors: [{ path, message }] }` e a tela mostra junto do seletor.
 */
import { findMarcosDaMovimentacao } from "@modules/issue/movimentacao.dao";
import {
  MENSAGEM_COMENTE_ANTES_DE_MOVER,
  isComentarioExigido,
  isMovimentacaoLiberada,
  type MarcosDaMovimentacao,
  type QuemMove,
} from "@modules/issue/movimentacao.rules";
import { createFieldError } from "@utils/field-error";

export type MovimentacaoDeps = {
  findMarcos: (issueId: string, userId: string) => Promise<MarcosDaMovimentacao | null>;
};

export type PedidoDeMovimentacao = QuemMove & { issueIds: string[]; userId: string };

export function createMovimentacaoService(deps: MovimentacaoDeps = { findMarcos: findMarcosDaMovimentacao }) {
  const isLiberado = async (issueId: string, userId: string) => {
    const marcos = await deps.findMarcos(issueId, userId);
    return !marcos || isMovimentacaoLiberada(marcos);
  };

  return {
    async requireComentarioAntesDeMover({ issueIds, userId, ...quem }: PedidoDeMovimentacao): Promise<void> {
      if (!isComentarioExigido(quem) || !issueIds.length) return;
      const liberados = await Promise.all(issueIds.map((issueId) => isLiberado(issueId, userId)));
      if (liberados.every(Boolean)) return;
      throw createFieldError("state_id", MENSAGEM_COMENTE_ANTES_DE_MOVER);
    },
  };
}

export const movimentacaoService = createMovimentacaoService();
