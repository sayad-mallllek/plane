/**
 * `POST /workspaces/:slug/projects/:project_id/inbox-issues/from-chat/`
 *
 * Opens the ticket from a chat conversation: the request is born in
 * triage like any other (`createSolicitacao`), with the transcript in the
 * description, the conversation files attached, the priority (urgent is the
 * service desk "client blocked"), the module and the entity (the one chosen in the modal or, with no
 * choice, the conversation's). The addendum comes from the rich text editor and goes
 * before the transcript.
 *
 * The ticket points to the conversation (`external_source = "chat"`, `external_id =
 * <session>`); the conversation keeps the shortcut to the ticket when the agent
 * confirms in the chat-backend (`POST /workspaces/:slug/sessions/:id/chamado/`),
 * which only accepts a ticket that points to it. One conversation, one ticket.
 *
 * The chat tables (`chat_sessions`, `chat_messages`) are read by SQL: they belong
 * to the chat-backend, and this schema does not declare them.
 */

import { Elysia } from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import {
  createSolicitacao,
  findCamposQueFaltamNaSolicitacao,
  findErrosDaSolicitacao,
  requireSistemaDoEspaco,
} from "@utils/intake";
import { EProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { getWorkspaceOrFail } from "@utils/workspace";
import { copyAnexosDaConversa } from "@modules/chat-chamado/anexos";
import {
  buildTranscricaoHtml,
  escapeHtml,
  type MensagemDoChat,
  type SessaoDoChat,
} from "@modules/chat-chamado/transcricao";
import { buildNumerosDaSolicitacao } from "@utils/numero-do-chamado";

const PRIORIDADES = new Set(["urgent", "high", "medium", "low", "none"]);
const ORIGEM = "chat";
const LIMITE_DO_TITULO = 250;

type Corpo = {
  session_id?: unknown;
  name?: unknown;
  priority?: unknown;
  module_id?: unknown;
  description_html?: unknown;
  /** Absent: the conversation's entity. Empty or null: no entity. */
  entity_id?: unknown;
  chat_url?: unknown;
};

type Sessao = SessaoDoChat & { id: string; entity_id: string | null };

async function readConversa(slug: string, sessionId: string): Promise<Sessao | null> {
  const linhas = (await prisma.$queryRaw`
    SELECT id::text AS id, protocol, client_name, client_phone, channel, created_at, entity_id::text AS entity_id
      FROM chat_sessions WHERE id::text = ${sessionId} AND workspace_id = ${slug} LIMIT 1`) as Sessao[];
  return linhas[0] ?? null;
}

const readMensagens = (sessionId: string) =>
  prisma.$queryRaw`
    SELECT sender, sender_name, type, text, media_key, media_mime, media_name, deleted_at, created_at
      FROM chat_messages WHERE session_id::text = ${sessionId} ORDER BY created_at ASC` as Promise<
    Array<MensagemDoChat & { media_mime: string | null }>
  >;

const findChamadoDaConversa = (sessionId: string) =>
  prisma.issue.findFirst({
    where: { externalSource: ORIGEM, externalId: sessionId, deletedAt: null },
    select: { id: true },
  });

const readTexto = (valor: unknown): string => (typeof valor === "string" ? valor.trim() : "");

/** The ticket entity: the one given in the body takes precedence over the conversation's. */
const readEntidade = (corpo: Corpo, sessao: Sessao): string | null =>
  corpo.entity_id === undefined ? sessao.entity_id : readTexto(corpo.entity_id) || null;

const isHtml = (texto: string) => texto.startsWith("<");
const readTextoDoHtml = (html: string) => html.replace(/<[^>]+>/g, "").trim();

/**
 * The addendum as it goes in the description: the editor HTML as received; plain text
 * (old client) escaped in a paragraph. An empty editor (`<p></p>`) is not included.
 */
function buildComplemento(valor: unknown): string {
  const texto = readTexto(valor);
  if (!readTextoDoHtml(texto)) return "";
  return isHtml(texto) ? texto : `<p>${escapeHtml(texto)}</p>`;
}

function buildTitulo(corpo: Corpo, sessao: Sessao): string {
  const informado = readTexto(corpo.name);
  const quem = sessao.client_name || sessao.client_phone || "Client";
  return (informado || `Chat ${sessao.protocol}: ${quem}`).slice(0, LIMITE_DO_TITULO);
}

/** Business refusal, with the message the agent reads. */
function refuse(
  set: { status?: number | string },
  status: number,
  detail: string,
  extra: Record<string, unknown> = {}
) {
  set.status = status;
  return { detail, ...extra };
}

export const chatChamadoModule = new Elysia({ prefix: "/workspaces/:slug/projects" })
  .use(authPlugin)
  .post("/:project_id/inbox-issues/from-chat/", async ({ params: { slug, project_id }, body, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    // One question only: opening a ticket from the conversation is a chat action, in the workspace.
    // Support opens a request for ANY system, including those
    // it is not a member of: triage belongs to whoever receives the request, not whoever opens it.
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.CHAT_ABRIR_CHAMADO);
    await requireSistemaDoEspaco(project_id, ws.id);
    const corpo = (body ?? {}) as Corpo;
    const sessionId = readTexto(corpo.session_id);
    const prioridade = readTexto(corpo.priority) || "none";
    const moduleId = readTexto(corpo.module_id);

    const sessao = sessionId ? await readConversa(slug, sessionId) : null;
    if (!sessao) return refuse(set, 404, "Conversation not found.");
    const existente = await findChamadoDaConversa(sessao.id);
    if (existente) return refuse(set, 409, "This conversation already has a ticket.", { issue_id: existente.id });
    if (!PRIORIDADES.has(prioridade)) return refuse(set, 422, "Invalid priority.");
    const entityId = readEntidade(corpo, sessao);
    // The description is the conversation transcript: only the entity is required here.
    const erros = [
      ...findCamposQueFaltamNaSolicitacao({ entityId, exigeDescricao: false }),
      ...(await findErrosDaSolicitacao({ projectId: project_id, workspaceId: ws.id, moduleId, entityId })),
    ];
    if (erros.length) return refuse(set, 422, erros[0]!.message, { errors: erros });

    const mensagens = await readMensagens(sessao.id);
    const descricao =
      buildComplemento(corpo.description_html) +
      buildTranscricaoHtml(sessao, mensagens, readTexto(corpo.chat_url) || null);

    const issue = await createSolicitacao({
      workspaceId: ws.id,
      projectId: project_id,
      user,
      name: buildTitulo(corpo, sessao),
      priority: prioridade,
      descriptionHtml: descricao,
      entityId,
      moduleId: moduleId || null,
      externalSource: ORIGEM,
      externalId: sessao.id,
      headers,
      auditMetadata: { origem: ORIGEM, protocolo: sessao.protocol },
    });
    const anexos = await copyAnexosDaConversa(
      { issueId: issue.id, projectId: project_id, workspaceId: ws.id },
      mensagens
    );

    const projeto = await prisma.project.findUniqueOrThrow({
      where: { id: project_id },
      select: { identifier: true, name: true },
    });
    set.status = 201;
    return {
      id: issue.id,
      issue: buildNumerosDaSolicitacao(issue, projeto),
      anexos: anexos.copiados,
      anexos_falharam: anexos.falharam,
    };
  });
