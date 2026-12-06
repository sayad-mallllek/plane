/**
 * Mandatory comment before changing the ticket stage. Pure rule, no
 * database: the milestones come from `movimentacao.dao.ts` and whoever applies it is
 * `movimentacao.service.ts`.
 *
 * A person can only move the ticket if they commented on it AFTER the last stage
 * change (or after creation, when it never changed). Whoever only creates the ticket
 * and system moves (triage acceptance, chat, scripts with an API
 * key) do not go through here.
 *
 * The requirement is an action of the permission matrix
 * (`issue.require_comment_to_move`): CHECKED on the person's effective role (with
 * per-person exceptions) = must comment; unchecked = moves directly.
 */
import type { Credencial } from "@middleware/auth";
import { EProjectAction, roleCan, type EffectiveRole } from "@utils/permissions";

export const MENSAGEM_COMENTE_ANTES_DE_MOVER = "Comment on the ticket before changing the stage.";

export type MarcosDaMovimentacao = {
  criadoEm: Date;
  ultimaMudancaDeEtapaEm: Date | null;
  ultimoComentarioDoUsuarioEm: Date | null;
};

export function isMovimentacaoLiberada(marcos: MarcosDaMovimentacao): boolean {
  if (!marcos.ultimoComentarioDoUsuarioEm) return false;
  const referencia = marcos.ultimaMudancaDeEtapaEm ?? marcos.criadoEm;
  // Strictly after: the comment that allowed one change does not allow the next.
  return marcos.ultimoComentarioDoUsuarioEm.getTime() > referencia.getTime();
}

/** Only the logged-in person needs to comment; scripts and integrations move without a comment. */
const EXIGE_COMENTARIO: Record<Credencial, boolean> = {
  sessao: true,
  "chave-de-api": false,
};

export type QuemMove = { credencial: Credencial; role: EffectiveRole };

export const isComentarioExigido = ({ credencial, role }: QuemMove): boolean =>
  (EXIGE_COMENTARIO[credencial] ?? false) && roleCan(role, EProjectAction.ISSUE_REQUIRE_COMMENT_TO_MOVE);
