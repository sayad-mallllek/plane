/**
 * The reply to the customer when the ticket they opened is completed.
 *
 * Whoever opens through the portal disappears from the process: the team works inside Plane and the
 * customer portal only shows the status label. Seeing "Concluído" without a single
 * word is exactly the complaint, so when completing a ticket that WAS BORN
 * in the portal, someone needs to write the follow-up.
 *
 * ## Where the reply lives (no new column)
 *
 * `portal_requests` links account to ticket and has nowhere to store text. Instead of
 * gaining a column, the reply is a COMMENT on the ticket itself, marked with
 * `externalSource = "portal_resposta"` and `access = "EXTERNAL"`, the same origin
 * mark that `@utils/intake-replication` already uses to avoid duplicating a copy.
 * These come for free: the text (`commentHtml`/`commentStripped`), who replied
 * (`actorId`) and when (`createdAt`), and the team reads in the ticket history
 * exactly what was said to the customer, which is what it needs before
 * replying again.
 *
 * "I will not reply" is an `issue_activities` row with `field = "portal_resposta"` and
 * `newValue = "dispensada"`. An unknown field draws nothing in the screen's
 * trail (the web `AdditionalActivityRoot` returns empty), so it works as a
 * silent mark with author and date.
 *
 * ## Why the pending state is DERIVED, not recorded by whoever completes
 *
 * Completing happens through many paths: dragging on the board, changing the state in the
 * detail, in the peek, in the spreadsheet, through triage, through the triage item, in bulk,
 * through the API. If the pending state were a stamp written at completion, every path
 * would be a chance to forget the stamp. Here it is a QUERY: portal origin
 * + state in the `completed` group + no reply + no dismissal. No path
 * is left out because no path needs to cooperate.
 */

import type { Prisma } from "@prisma/client";
import prisma from "@db";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { publishRealtime } from "@utils/realtime";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

/** Mark that separates the reply to the customer from any other comment on the ticket. */
export const MARCA_DA_RESPOSTA = "portal_resposta";

/** `newValue` of the "completed without replying" mark. */
export const DISPENSADA = "dispensada";

/**
 * The mark that the reply (or the dismissal) gets when the CUSTOMER reopens the
 * request. The pending queue and the "already answered" check look only at the current
 * mark: without changing the mark, a ticket reopened and completed again would never
 * ask for a reply again. The text stays on the ticket and in the portal
 * conversation, as history.
 */
export const MARCA_DA_RESPOSTA_ANTERIOR = "portal_resposta_anterior";

/** State group that counts as completion (see `packages/constants/src/state.ts`). */
const GRUPO_CONCLUIDO = "completed";

const LIMITE = { resposta: 20000, motivo: 500, lista: 20 } as const;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapar(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/**
 * What the team typed becomes HTML here, escaped.
 *
 * The reply is content that leaves the application: accepting ready-made HTML from the
 * browser would mean accepting third-party markup in the customer portal. The text
 * goes in as text and the formatting is reduced to paragraph and line break.
 */
function paraHtml(texto: string): string {
  const paragrafos = texto
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragrafos.length) return "<p></p>";
  return paragrafos.map((p) => `<p>${escapar(p).replace(/\n/g, "<br />")}</p>`).join("");
}

function nomeDeQuemRespondeu(actor: { displayName: string; firstName: string; lastName: string } | null): string {
  if (!actor) return "Support team";
  const completo = `${actor.firstName} ${actor.lastName}`.trim();
  return actor.displayName || completo || "Support team";
}

/**
 * The reply as the CUSTOMER reads it: plain text, author and date.
 *
 * Plain text on purpose: the portal page does not render HTML anywhere,
 * and what comes out of here is written by people, not by an editor.
 */
export function serializarResposta(comentarios: any[] | undefined) {
  const resposta = comentarios?.[0];
  if (!resposta) return null;
  return {
    texto: resposta.commentStripped ?? "",
    respondida_por: nomeDeQuemRespondeu(resposta.actor ?? null),
    respondida_em: resposta.createdAt?.toISOString() ?? null,
  };
}

/** Completed ticket, portal origin, with no reply and no dismissal. */
const AGUARDANDO_RESPOSTA = {
  deletedAt: null,
  archivedAt: null,
  state: { group: GRUPO_CONCLUIDO },
  comments: { none: { externalSource: MARCA_DA_RESPOSTA, deletedAt: null } },
  activities: { none: { field: MARCA_DA_RESPOSTA, newValue: DISPENSADA, deletedAt: null } },
} as const;

const PENDENTE_INCLUDE = {
  issue: {
    select: {
      id: true,
      name: true,
      sequenceId: true,
      updatedAt: true,
      projectId: true,
      project: { select: { id: true, name: true, identifier: true } },
      state: { select: { name: true } },
      // The portal account, when the request came from there.
      portalRequest: { select: { account: { select: { name: true } } } },
    },
  },
} as const;

/**
 * Name of whoever is waiting for the reply: the portal account or whoever opened the request.
 *
 * `IntakeIssue` stores only the id of who opened it, with no relation to `users`, hence the
 * names come ready from outside, resolved in a single query for the whole list
 * instead of one per row.
 */
function nomeDeQuemEspera(solicitacao: any, nomes: Map<string, string>): string {
  const conta = solicitacao.issue?.portalRequest?.account?.name;
  if (conta) return conta;
  return nomes.get(solicitacao.createdById ?? "") ?? "Requester";
}

/** The names of whoever opened each request, in a single query. */
async function nomesDeQuemAbriu(ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unicos.length) return new Map();
  const pessoas = await prisma.user.findMany({
    where: { id: { in: unicos } },
    select: { id: true, displayName: true, firstName: true, lastName: true, email: true },
  });
  return new Map(
    pessoas.map((p) => {
      const completo = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
      return [p.id, p.displayName || completo || p.email || "Requester"];
    })
  );
}

function serializarPendente(solicitacao: any, nomes: Map<string, string>) {
  const chamado = solicitacao.issue;
  return {
    issue_id: chamado.id,
    project_id: chamado.projectId,
    codigo: `${chamado.project?.identifier ?? ""}-${chamado.sequenceId}`,
    titulo: chamado.name,
    sistema: chamado.project?.name ?? "",
    estado: chamado.state?.name ?? "",
    cliente: nomeDeQuemEspera(solicitacao, nomes),
    // The screen promises different things depending on the origin: the portal shows it in the
    // customer account, the others notify whoever opened it.
    origem: solicitacao.source ?? "in-app",
    concluido_em: chamado.updatedAt?.toISOString() ?? null,
  };
}

/**
 * What THIS user needs to reply to.
 *
 * Scoped by assignee, not the whole workspace: whoever changes the state of a
 * ticket already becomes its assignee (see the ticket PATCH), so whoever
 * completed it is always in this list, and whoever has nothing to do with the ticket
 * gets no dialog at all.
 */
export async function respostasPendentes(workspaceId: string, userId: string) {
  const solicitacoes = await prisma.intakeIssue.findMany({
    where: {
      deletedAt: null,
      issue: {
        ...AGUARDANDO_RESPOSTA,
        workspaceId,
        assignees: { some: { assigneeId: userId, deletedAt: null } },
      },
    },
    include: PENDENTE_INCLUDE,
    orderBy: { issue: { updatedAt: "desc" } },
    take: LIMITE.lista,
  });
  const comChamado = solicitacoes.filter((s) => s.issue);
  const nomes = await nomesDeQuemAbriu(comChamado.map((s) => s.createdById));
  return comChamado.map((s) => serializarPendente(s, nomes));
}

export type PedidoAResponder = Awaited<ReturnType<typeof pedidoAResponder>>;

/**
 * The request behind a ticket, or `null` when the ticket was not born from one.
 *
 * `IntakeIssue.issueId` is optional in the database (deleting the ticket left the link
 * pointing at nothing), so a request without a ticket is filtered HERE, once.
 * Without that, every later use would have to repeat the check, or worse,
 * silence the compiler with `!` and break in production the day one shows up.
 */
export async function pedidoAResponder(workspaceId: string, issueId: string) {
  const solicitacao = await prisma.intakeIssue.findFirst({
    where: { issueId, deletedAt: null, issue: { workspaceId, deletedAt: null } },
    include: {
      issue: {
        select: {
          id: true,
          name: true,
          projectId: true,
          workspaceId: true,
          state: { select: { group: true } },
          portalRequest: { select: { id: true, accountId: true, account: { select: { name: true } } } },
        },
      },
    },
  });
  if (!solicitacao?.issue) return null;
  return { ...solicitacao, issue: solicitacao.issue };
}

/** Has it been answered (or explicitly dismissed)? */
export async function jaResolvido(issueId: string): Promise<boolean> {
  const [resposta, dispensa] = await Promise.all([
    prisma.issueComment.findFirst({
      where: { issueId, externalSource: MARCA_DA_RESPOSTA, deletedAt: null },
      select: { id: true },
    }),
    prisma.issueActivity.findFirst({
      where: { issueId, field: MARCA_DA_RESPOSTA, newValue: DISPENSADA, deletedAt: null },
      select: { id: true },
    }),
  ]);
  return Boolean(resposta || dispensa);
}

/** Is the ticket completed? Only then does it make sense to reply to the customer. */
export function estaConcluido(pedido: { issue: { state: { group: string } | null } }): boolean {
  return pedido.issue.state?.group === GRUPO_CONCLUIDO;
}

type Autor = { id: string; email?: string | null };

type Contexto = {
  pedido: NonNullable<PedidoAResponder>;
  autor: Autor;
  headers?: Record<string, string | undefined>;
};

/**
 * Saves the reply to the customer and returns it already in the format the portal reads.
 *
 * The reply is born as an EXTERNAL comment on the ticket: the team sees in the history
 * what was said outwards, and the customer sees the same thing in the portal.
 */
/**
 * The reply as written: in the rich editor (HTML) or in plain text. The HTML
 * goes through the same allow list as the portal (`limparTextoDoCliente`): it goes
 * outside, and no markup from the writer reaches the customer unfiltered.
 */
export type RespostaEscrita = { texto: string; html: string };

export function readRespostaEscrita(corpo: { resposta?: unknown; resposta_html?: unknown }): RespostaEscrita {
  if (corpo.resposta_html !== undefined && corpo.resposta_html !== null) {
    const html = limparTextoDoCliente(corpo.resposta_html);
    return { html, texto: textoSemMarcacao(html).slice(0, LIMITE.resposta) };
  }
  const texto = String(corpo.resposta ?? "")
    .trim()
    .slice(0, LIMITE.resposta);
  return { texto, html: paraHtml(texto) };
}

export async function registrarResposta(ctx: Contexto & { resposta: RespostaEscrita }) {
  const { pedido, autor, headers } = ctx;
  const { texto, html } = ctx.resposta;
  const chamado = pedido.issue;

  const comentario = await prisma.issueComment.create({
    data: {
      issueId: chamado.id,
      actorId: autor.id,
      createdById: autor.id,
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
      commentHtml: html,
      // The plain text (with line breaks): it is what the portal summary shows.
      commentStripped: texto,
      access: "EXTERNAL",
      externalSource: MARCA_DA_RESPOSTA,
    },
    select: {
      id: true,
      commentHtml: true,
      commentStripped: true,
      createdAt: true,
      actor: { select: { displayName: true, firstName: true, lastName: true } },
    },
  });

  publishRealtime(chamado.workspaceId, {
    entity: "comment",
    action: "create",
    project_id: chamado.projectId,
    issue_id: chamado.id,
    id: comentario.id,
    actor: autor.id,
  });
  publishRealtime(chamado.workspaceId, {
    entity: "issue",
    action: "update",
    project_id: chamado.projectId,
    id: chamado.id,
    actor: autor.id,
  });

  // LGPD: content leaving the application to an outside person. What is recorded is
  // who wrote it, which account it went to and the size, never the text itself.
  recordAudit({
    workspaceId: chamado.workspaceId,
    entity: AUDIT_ENTITIES.ISSUE,
    entityId: chamado.id,
    action: AUDIT_ACTIONS.COMMENT,
    actor: autor,
    headers,
    metadata: {
      origem: "portal",
      resposta_ao_cliente: "enviada",
      project_id: chamado.projectId,
      conta_id: pedido.issue.portalRequest?.accountId ?? null,
      comentario_id: comentario.id,
      caracteres: texto.length,
    },
  });

  // Whoever opened the request through the portal reads the reply there. Whoever opened it from
  // inside (support relaying a phone request, someone on the team)
  // has no portal to open: they need the bell.
  await avisarQuemPediu({ solicitacao: pedido, autorId: autor.id, texto });

  return serializarResposta([comentario]);
}

/**
 * Lights up the bell of whoever opened the request.
 *
 * Only for origins that are NOT the portal: in the portal the reply appears in the customer
 * account, and sending a notification to an account that is not a Plane user
 * does not exist. It also does not notify someone who replied to themselves: opening and resolving
 * your own request is routine, and the bell in that case is just noise.
 */
async function avisarQuemPediu(opts: {
  solicitacao: NonNullable<PedidoAResponder>;
  autorId: string;
  texto: string;
}): Promise<void> {
  const { solicitacao, autorId, texto } = opts;
  if (solicitacao.issue.portalRequest) return;

  const destinatario = solicitacao.createdById;
  if (!destinatario || destinatario === autorId) return;

  const ativo = await prisma.user.findFirst({
    where: { id: destinatario, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!ativo) return;

  const chamado = solicitacao.issue;
  await prisma.notification.create({
    data: {
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
      issueId: chamado.id,
      receiverId: destinatario,
      actorId: autorId,
      title: "Reply to your request",
      message: texto.slice(0, 200),
      entity: "issue",
      entityId: chamado.id,
      data: { type: "solicitacao_respondida" },
      triggered: "comment",
    },
  });
  publishRealtime(chamado.workspaceId, {
    entity: "notification",
    action: "create",
    receiver: destinatario,
  } as any);
}

/**
 * Records that the ticket was completed WITHOUT a reply to the customer.
 *
 * It is not the same as "nobody asked": it is someone's decision, with name and
 * time, and it leaves the pending queue so it does not become a permanent alarm.
 */
export async function dispensarResposta(ctx: Contexto & { motivo?: string }) {
  const { pedido, autor, headers } = ctx;
  const motivo = (ctx.motivo ?? "").trim().slice(0, LIMITE.motivo);
  const chamado = pedido.issue;

  await prisma.issueActivity.create({
    data: {
      issueId: chamado.id,
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
      actorId: autor.id,
      verb: "updated",
      field: MARCA_DA_RESPOSTA,
      newValue: DISPENSADA,
      oldValue: motivo || null,
      comment: "completed without replying to the customer",
      epoch: Date.now(),
    },
  });

  recordAudit({
    workspaceId: chamado.workspaceId,
    entity: AUDIT_ENTITIES.ISSUE,
    entityId: chamado.id,
    action: AUDIT_ACTIONS.UPDATE,
    actor: autor,
    headers,
    metadata: {
      origem: "portal",
      resposta_ao_cliente: DISPENSADA,
      project_id: chamado.projectId,
      conta_id: pedido.issue.portalRequest?.accountId ?? null,
      motivo: motivo || null,
    },
  });

  return { dispensada: true as const };
}

/**
 * Archives the current reply and dismissal: the customer reopened, and the next
 * completion has to ask for a reply again. See `MARCA_DA_RESPOSTA_ANTERIOR`.
 */
export async function archiveRespostaVigente(tx: Prisma.TransactionClient, issueId: string): Promise<void> {
  await tx.issueComment.updateMany({
    where: { issueId, externalSource: MARCA_DA_RESPOSTA, deletedAt: null },
    data: { externalSource: MARCA_DA_RESPOSTA_ANTERIOR },
  });
  await tx.issueActivity.updateMany({
    where: { issueId, field: MARCA_DA_RESPOSTA, deletedAt: null },
    data: { field: MARCA_DA_RESPOSTA_ANTERIOR },
  });
}
