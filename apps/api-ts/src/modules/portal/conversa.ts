/**
 * The request conversation in the portal: what the customer wrote and what the
 * team replied to them.
 *
 * Everything lives in `issue_comments`, with no new table, separated from internal
 * comments by the origin mark (`external_source`):
 *
 *  - `portal_cliente`: the customer wrote it (reply, reopening reason or
 *    note on closing). `external_id` stores the type. `actor_id` stays null:
 *    the portal account is not a Plane user.
 *  - `portal_resposta` and `portal_resposta_anterior`: the team's reply on
 *    completion (see `@modules/portal/resposta`).
 *
 * An internal team comment NEVER enters here, whatever its `access`
 * is: the portal only shows what was written for the customer.
 */

import prisma from "@db";
import { MARCA_DA_RESPOSTA, MARCA_DA_RESPOSTA_ANTERIOR } from "@modules/portal/resposta";

export const MARCA_DO_CLIENTE = "portal_cliente";

export const TIPOS_DE_INTERACAO = {
  INTERACAO: "interacao",
  REABERTURA: "reabertura",
  ENCERRAMENTO: "encerramento",
} as const;
export type TipoDeInteracao = (typeof TIPOS_DE_INTERACAO)[keyof typeof TIPOS_DE_INTERACAO];

const MARCAS_DA_CONVERSA = [MARCA_DO_CLIENTE, MARCA_DA_RESPOSTA, MARCA_DA_RESPOSTA_ANTERIOR];

export const CONVERSA_INCLUDE = {
  where: { externalSource: { in: MARCAS_DA_CONVERSA }, deletedAt: null },
  orderBy: { createdAt: "asc" },
  select: {
    id: true,
    commentHtml: true,
    commentStripped: true,
    createdAt: true,
    externalSource: true,
    externalId: true,
    actor: { select: { displayName: true, firstName: true, lastName: true } },
  },
} as const;

type Comentario = {
  id: string;
  commentHtml: string;
  commentStripped: string;
  createdAt: Date | null;
  externalSource: string | null;
  externalId: string | null;
  actor: { displayName: string; firstName: string; lastName: string } | null;
};

const EQUIPE = "Support team";

function nomeDaEquipe(actor: Comentario["actor"]): string {
  if (!actor) return EQUIPE;
  return actor.displayName || `${actor.firstName} ${actor.lastName}`.trim() || EQUIPE;
}

/** Name the TEAM sees on the customer's comment, inside Plane. */
export const buildNomeDoClienteNoChamado = (nomeDaConta: string) => `${nomeDaConta} (customer)`;

export function serializarInteracao(c: Comentario, nomeDaConta: string) {
  const doCliente = c.externalSource === MARCA_DO_CLIENTE;
  return {
    id: c.id,
    autor: doCliente ? ("cliente" as const) : ("equipe" as const),
    tipo: doCliente ? (c.externalId ?? TIPOS_DE_INTERACAO.INTERACAO) : "resposta",
    nome: doCliente ? nomeDaConta : nomeDaEquipe(c.actor),
    texto_html: c.commentHtml,
    enviada_em: c.createdAt?.toISOString() ?? null,
  };
}

export function serializarConversa(comentarios: Comentario[] | undefined, nomeDaConta: string) {
  return (comentarios ?? []).map((c) => serializarInteracao(c, nomeDaConta));
}

/** The current team reply, most recent first (format of `serializarResposta`). */
export function filterRespostaVigente(comentarios: Comentario[] | undefined): Comentario[] {
  return (comentarios ?? []).filter((c) => c.externalSource === MARCA_DA_RESPOSTA).toReversed();
}

/** The customer's reply on that ticket, to tie in the attachment uploaded with it. */
export async function isInteracaoDoChamado(issueId: string, interacaoId: string): Promise<boolean> {
  const comentario = await prisma.issueComment.findFirst({
    where: { id: interacaoId, issueId, externalSource: MARCA_DO_CLIENTE, deletedAt: null },
    select: { id: true },
  });
  return Boolean(comentario);
}
