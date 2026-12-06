/**
 * Who gets into a conversation through routes that do not carry the space in the URL:
 * history, transcript by protocol, attachment and rating.
 *
 *  - The customer enters with the conversation's own token (`?token=`).
 *  - The team must serve in the CONVERSATION'S space (`chat.atender`) and
 *    see it by the same rule as the list (`isSessaoVisivel`): their own
 *    always, others' with `chat.ver_todas`, queue and bot with `chat.ver_fila`.
 *    A conversation the person cannot see answers 404, as if it did not exist.
 *  - The transcript by protocol is team-only and requires just `chat.atender`
 *    in the conversation's space, without the list rule: the protocol arrives via the
 *    "View conversation" link stored on the ticket, and whoever handles the ticket (IT, Quality)
 *    needs to read another person's conversation. The rating is still cut off by
 *    `chat.ver_avaliacao` in the route.
 *
 * Before, being logged in to Plane was enough: any account read the history of
 * any space and the agent stored the customer's rating on the conversation itself.
 */

import prisma from "@db";
import { verifyClientToken } from "@/auth";
import { authorizeChat, isNegado, type Negado } from "@/acesso";
import { CHAT_ACTION, hasChatAction } from "@/permissoes";
import { isSessaoVisivel } from "@/visibilidade";

type SessaoDoAcesso = { id: string; workspaceId: string; status: string; assignedAttendantId: string | null };

export type AcessoDaEquipe = { papel: "attendant"; userId: string };
export type AcessoDaSessao = { papel: "client" } | AcessoDaEquipe;

export const NAO_ENCONTRADO: Negado = { status: 404, body: { detail: "Conversation not found." } };

/** The rating belongs to the customer: the team neither stores nor overwrites it. */
export const SO_O_CLIENTE_AVALIA: Negado = { status: 403, body: { detail: "Only the customer rates the conversation." } };

export async function isClienteDaSessao(sessionId: string, token: unknown): Promise<boolean> {
  const claims = await verifyClientToken(typeof token === "string" ? token : null);
  return claims?.sessionId === sessionId;
}

/**
 * Can the person still see the conversation, by the list rule? It decides whether
 * their socket may open the conversation and whether it stays attached to it after a
 * transfer.
 */
export async function isSessaoVisivelPara(userId: string, sessao: SessaoDoAcesso): Promise<boolean> {
  const [verTodas, verFila] = await Promise.all([
    hasChatAction(sessao.workspaceId, userId, CHAT_ACTION.VER_TODAS),
    hasChatAction(sessao.workspaceId, userId, CHAT_ACTION.VER_FILA),
  ]);
  return isSessaoVisivel({ userId, verTodas, verFila }, sessao);
}

export async function authorizeEquipeNaSessao(
  sessao: SessaoDoAcesso,
  headers: unknown
): Promise<AcessoDaEquipe | Negado> {
  const acesso = await authorizeChat(sessao.workspaceId, headers, CHAT_ACTION.ATENDER);
  if (isNegado(acesso)) return acesso;
  if (!(await isSessaoVisivelPara(acesso.userId, sessao))) return NAO_ENCONTRADO;
  return { papel: "attendant", userId: acesso.userId };
}

export async function authorizeSessao(
  sessao: SessaoDoAcesso,
  token: unknown,
  headers: unknown
): Promise<AcessoDaSessao | Negado> {
  if (await isClienteDaSessao(sessao.id, token)) return { papel: "client" };
  return authorizeEquipeNaSessao(sessao, headers);
}

const findSessao = (where: { id: string } | { protocol: string }) =>
  prisma.chatSession.findUnique({ where, include: { contact: true } });

type SessaoComContato = NonNullable<Awaited<ReturnType<typeof findSessao>>>;
export type SessaoAutorizada<A> = { sessao: SessaoComContato; acesso: A };

/** History and attachment: the conversation's customer or the team that sees it. */
export async function authorizeSessaoPorId(
  id: string,
  token: unknown,
  headers: unknown
): Promise<SessaoAutorizada<AcessoDaSessao> | Negado> {
  const sessao = await findSessao({ id });
  if (!sessao) return NAO_ENCONTRADO;
  const acesso = await authorizeSessao(sessao, token, headers);
  return isNegado(acesso) ? acesso : { sessao, acesso };
}

/** Transcript by protocol: whoever serves in the conversation's space; the customer token does not open it. */
export async function authorizeTranscricao(
  protocol: string,
  headers: unknown
): Promise<SessaoAutorizada<AcessoDaEquipe> | Negado> {
  const sessao = await findSessao({ protocol });
  if (!sessao) return NAO_ENCONTRADO;
  const acesso = await authorizeChat(sessao.workspaceId, headers, CHAT_ACTION.ATENDER);
  return isNegado(acesso) ? acesso : { sessao, acesso: { papel: "attendant", userId: acesso.userId } };
}
