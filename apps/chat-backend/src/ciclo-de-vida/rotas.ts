/**
 * Lifecycle routes of the conversation, each with its matrix action:
 * close with classification (`chat.encerrar`), pause and resume
 * (`chat.pausar`), link the ticket opened from the conversation
 * (`chat.abrir_chamado`), resend a failed message and read the reason
 * catalog (`chat.atender`).
 *
 * Every route checks that the conversation belongs to the URL space: the chat `workspaceId`
 * is the slug, and without that check the id of another conversation would suffice.
 */

import { Elysia } from "elysia";
import prisma from "@db";
import { authorizeChat, isNegado } from "@/acesso";
import { linkChamado } from "@/chamado";
import { parseCatalogoDeMotivos } from "@/ciclo-de-vida/encerramento-regras";
import { pauseAtendimento, resumeAtendimento } from "@/ciclo-de-vida/pausa";
import { EncerramentoError, closeWithEncerramento, type DadosDoEncerramento } from "@/encerramento";
import { serializeMessage } from "@/messages";
import { resendMessage } from "@/outbound";
import { CHAT_ACTION } from "@/permissoes";
import { withoutAvaliacao, serializeSession } from "@/sessoes";

type Set = { status?: number | string };

const NAO_ENCONTRADO = { detail: "Conversation not found." };

function deny(set: Set, status: number, body: unknown) {
  set.status = status;
  return body;
}

const isDoEspaco = async (sessionId: string, slug: string) =>
  Boolean(await prisma.chatSession.findFirst({ where: { id: sessionId, workspaceId: slug }, select: { id: true } }));

const readSessao = async (id: string) =>
  withoutAvaliacao(serializeSession(await prisma.chatSession.findUniqueOrThrow({ where: { id } })));

/** Pause/resume: 409 when the conversation is not in the starting state. */
const changePausa =
  (mudar: (id: string) => Promise<boolean>, conflito: string) =>
  async ({
    params: { slug, id },
    headers,
    set,
  }: {
    params: { slug: string; id: string };
    headers: unknown;
    set: Set;
  }) => {
    const acesso = await authorizeChat(slug, headers, CHAT_ACTION.PAUSAR);
    if (isNegado(acesso)) return deny(set, acesso.status, acesso.body);
    if (!(await isDoEspaco(id, slug))) return deny(set, 404, NAO_ENCONTRADO);
    if (!(await mudar(id))) return deny(set, 409, { detail: conflito });
    return readSessao(id);
  };

export const cicloDeVidaModule = new Elysia()
  .post("/workspaces/:slug/sessions/:id/close/", async ({ params: { slug, id }, body, headers, set }) => {
    const acesso = await authorizeChat(slug, headers, CHAT_ACTION.ENCERRAR);
    if (isNegado(acesso)) return deny(set, acesso.status, acesso.body);
    if (!(await isDoEspaco(id, slug))) return deny(set, 404, NAO_ENCONTRADO);
    try {
      await closeWithEncerramento(id, (body ?? {}) as DadosDoEncerramento, acesso.userId);
    } catch (e) {
      if (e instanceof EncerramentoError) return deny(set, e.status, { detail: e.message });
      throw e;
    }
    return readSessao(id);
  })

  .post(
    "/workspaces/:slug/sessions/:id/pause/",
    changePausa(pauseAtendimento, "It is only possible to pause a conversation in service.")
  )
  .post("/workspaces/:slug/sessions/:id/resume/", changePausa(resumeAtendimento, "This conversation is not paused."))

  .post("/workspaces/:slug/messages/:id/resend/", async ({ params: { slug, id }, headers, set }) => {
    const acesso = await authorizeChat(slug, headers, CHAT_ACTION.ATENDER);
    if (isNegado(acesso)) return deny(set, acesso.status, acesso.body);
    const mensagem = await prisma.chatMessage.findFirst({
      where: { id, session: { workspaceId: slug } },
      select: { id: true },
    });
    if (!mensagem) return deny(set, 404, { detail: "Message not found." });
    const reenviada = await resendMessage(id);
    if (!reenviada) return deny(set, 409, { detail: "Only a failed message can be resent." });
    return serializeMessage(reenviada, { full: true });
  })

  .post("/workspaces/:slug/sessions/:id/chamado/", async ({ params: { slug, id }, body, headers, set }) => {
    const acesso = await authorizeChat(slug, headers, CHAT_ACTION.ABRIR_CHAMADO);
    if (isNegado(acesso)) return deny(set, acesso.status, acesso.body);
    if (!(await isDoEspaco(id, slug))) return deny(set, 404, NAO_ENCONTRADO);
    const issueId = String((body as { issue_id?: unknown } | null)?.issue_id ?? "");
    const vinculada = issueId ? await linkChamado(id, issueId) : null;
    if (!vinculada) return deny(set, 404, { detail: "Ticket not found for this conversation." });
    return readSessao(id);
  })

  .get("/workspaces/:slug/close-reasons/", async ({ params: { slug }, headers, set }) => {
    const acesso = await authorizeChat(slug, headers, CHAT_ACTION.ATENDER);
    if (isNegado(acesso)) return deny(set, acesso.status, acesso.body);
    const cfg =
      (await prisma.botConfig.findUnique({ where: { workspaceId: slug }, select: { closeReasons: true } })) ??
      (await prisma.botConfig.create({ data: { workspaceId: slug }, select: { closeReasons: true } }));
    return { results: parseCatalogoDeMotivos(cfg.closeReasons) };
  });
