/**
 * The customer acts on the request they opened: replies, closes, reopens and
 * rates. Parity with the old `suporte/` Service Desk.
 *
 * Who can do what is decided ONCE, in `readAcoesDoCliente`; here each action
 * checks against it before writing, and the page draws the buttons with the same
 * result. What the customer writes becomes a ticket comment with the
 * `portal_cliente` mark (see `@modules/portal/conversa`), and whoever works on the ticket
 * is notified in the bell.
 *
 * A state change made by the customer does not go through the transition matrix: the
 * matrix is per role, and the customer has no role. The target is fixed and
 * conservative (Concluído on close, Em Análise on reopen) and is recorded in the
 * ticket trail without an author, with the customer's comment next to it.
 */

import prisma from "@db";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { markAtendidaPorQuemPediu } from "@utils/atendimento-da-solicitacao";
import { onEtapaDoChamadoAlterada } from "@utils/etapa-do-chamado";
import type { HttpError } from "@utils/field-error";
import { notifyInteracaoDoCliente } from "@utils/notifications";
import { publishRealtime } from "@utils/realtime";
import type { ContaDoPortal } from "@modules/portal/conta";
import { isUuid } from "@modules/portal/conta";
import { AVALIACAO_VIGENTE_INCLUDE } from "@modules/portal/avaliacao";
import { MARCA_DO_CLIENTE, TIPOS_DE_INTERACAO, type TipoDeInteracao } from "@modules/portal/conversa";
import {
  buildErrosDeCampo,
  pickEstadoDeEncerramento,
  pickEstadoDeReabertura,
  readAcoesDoCliente,
  readAvaliacao,
  readTextoDaInteracao,
  type AcoesDoCliente,
  type EstadoDoProjeto,
} from "@modules/portal/regras-do-cliente";
import { archiveRespostaVigente, DISPENSADA, MARCA_DA_RESPOSTA } from "@modules/portal/resposta";
import { SOLICITACAO_INCLUDE, serializar } from "@modules/portal/solicitacoes";

type Cabecalhos = Record<string, string | undefined>;
type Corpo = Record<string, unknown>;

const LIMITE_DO_MOTIVO = 2000;

const NAO_ENCONTRADA: HttpError = { status: 404, message: "Request not found." };

/** What each action answers when the request is not at the right point. */
const FORA_DE_HORA: Record<keyof AcoesDoCliente, string> = {
  responder: "This request no longer accepts replies. If the problem came back, reopen the request.",
  encerrar: "This request is already closed.",
  reabrir: "Only a completed request can be reopened.",
  avaliar: "The rating becomes available when the request is completed, once per completion.",
};

/** Title of the bell notification for whoever works on the ticket. */
const AVISO_POR_TIPO: Record<TipoDeInteracao, string> = {
  [TIPOS_DE_INTERACAO.INTERACAO]: "The customer replied",
  [TIPOS_DE_INTERACAO.REABERTURA]: "The customer reopened the request",
  [TIPOS_DE_INTERACAO.ENCERRAMENTO]: "The customer closed the request",
};

type Chamado = {
  id: string;
  name: string;
  projectId: string;
  workspaceId: string;
  state: { id: string; name: string; group: string } | null;
};

type Solicitacao = { chamado: Chamado; conta: ContaDoPortal; acoes: AcoesDoCliente };

/**
 * The account's request, with what it allows now. `404` also when it belongs
 * to another account: saying 403 would confirm that it exists.
 */
async function findSolicitacaoDaConta(conta: ContaDoPortal, issueId: string): Promise<Solicitacao> {
  if (!isUuid(issueId)) throw NAO_ENCONTRADA;
  const pedido = await prisma.portalRequest.findFirst({
    where: { accountId: conta.id, issueId, issue: { deletedAt: null } },
    select: {
      issue: {
        select: {
          id: true,
          name: true,
          projectId: true,
          workspaceId: true,
          state: { select: { id: true, name: true, group: true } },
          intakeIssues: {
            where: { deletedAt: null },
            select: { status: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
          portalEvaluations: { ...AVALIACAO_VIGENTE_INCLUDE, select: { id: true } },
        },
      },
    },
  });
  if (!pedido?.issue) throw NAO_ENCONTRADA;
  const { intakeIssues, portalEvaluations, ...chamado } = pedido.issue;
  const acoes = readAcoesDoCliente({
    intakeStatus: intakeIssues[0]?.status ?? -2,
    grupo: chamado.state?.group ?? "triage",
    avaliada: portalEvaluations.length > 0,
  });
  return { chamado, conta, acoes };
}

function requireAcao(solicitacao: Solicitacao, acao: keyof AcoesDoCliente): void {
  if (solicitacao.acoes[acao]) return;
  throw { status: 409, message: FORA_DE_HORA[acao] } satisfies HttpError;
}

/** The request as the page reads it, after the action. */
async function readSolicitacaoAtualizada(conta: ContaDoPortal, issueId: string) {
  const pedido = await prisma.portalRequest.findFirstOrThrow({
    where: { accountId: conta.id, issueId },
    include: SOLICITACAO_INCLUDE,
  });
  return serializar(pedido);
}

/** Saves what the customer wrote as a ticket comment and notifies the team. */
async function saveComentarioDoCliente(
  { chamado, conta }: Solicitacao,
  tipo: TipoDeInteracao,
  texto: { html: string; texto: string }
) {
  const comentario = await prisma.issueComment.create({
    data: {
      issueId: chamado.id,
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
      actorId: null,
      createdById: null,
      commentHtml: texto.html,
      commentStripped: texto.texto,
      access: "EXTERNAL",
      externalSource: MARCA_DO_CLIENTE,
      externalId: tipo,
    },
  });
  publishRealtime(chamado.workspaceId, {
    entity: "comment",
    action: "create",
    project_id: chamado.projectId,
    issue_id: chamado.id,
    id: comentario.id,
  });
  await notifyInteracaoDoCliente({
    workspaceId: chamado.workspaceId,
    projectId: chamado.projectId,
    issueId: chamado.id,
    title: AVISO_POR_TIPO[tipo],
    message: `${conta.name}: ${texto.texto}`,
    tipo,
  }).catch((erro) => console.error("[portal] failed to notify the team:", erro));
  return comentario;
}

/** LGPD trail: what the customer did, without the text they wrote. */
function recordAcaoDoCliente(solicitacao: Solicitacao, acao: string, headers?: Cabecalhos, extra: object = {}) {
  recordAudit({
    workspaceId: solicitacao.chamado.workspaceId,
    entity: AUDIT_ENTITIES.ISSUE,
    entityId: solicitacao.chamado.id,
    action: AUDIT_ACTIONS.UPDATE,
    actor: { id: solicitacao.conta.id, email: solicitacao.conta.email },
    headers,
    metadata: { origem: "portal", acao_do_cliente: acao, project_id: solicitacao.chamado.projectId, ...extra },
  });
}

async function findEstadosDoProjeto(projectId: string): Promise<EstadoDoProjeto[]> {
  return prisma.state.findMany({
    where: { projectId, deletedAt: null },
    select: { id: true, name: true, group: true, sequence: true, default: true },
  });
}

/**
 * Moves the ticket to the state chosen for the customer's action, with the trail and the
 * request following (fulfilled when the customer closes, accepted when reopening).
 */
async function moveChamado(chamado: Chamado, destino: EstadoDoProjeto, comentario: string) {
  const concluiu = destino.group === "completed";
  await prisma.$transaction(async (tx) => {
    await tx.issue.update({
      where: { id: chamado.id },
      data: { stateId: destino.id, completedAt: concluiu ? new Date() : null },
    });
    await tx.issueActivity.create({
      data: {
        issueId: chamado.id,
        workspaceId: chamado.workspaceId,
        projectId: chamado.projectId,
        actorId: null,
        verb: "updated",
        field: "state",
        oldValue: chamado.state?.name ?? null,
        newValue: destino.name,
        comment: comentario,
        epoch: Date.now(),
      },
    });
  });
  await onEtapaDoChamadoAlterada({
    issueId: chamado.id,
    grupo: destino.group,
    autorId: null,
    workspaceId: chamado.workspaceId,
    projectId: chamado.projectId,
  });
  // Closing is the customer themselves saying they were served: it closes the request.
  if (concluiu) {
    await markAtendidaPorQuemPediu({
      issueId: chamado.id,
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
    });
  }
  publishRealtime(chamado.workspaceId, {
    entity: "issue",
    action: "update",
    project_id: chamado.projectId,
    id: chamado.id,
  });
}

function requireEstado(estado: EstadoDoProjeto | null): EstadoDoProjeto {
  if (estado) return estado;
  // A project without the target state is a broken configuration, not a customer error.
  throw { status: 409, message: "Could not complete this now. Contact support." } satisfies HttpError;
}

function readMotivo(corpo: Corpo): string {
  return String(corpo.motivo ?? "")
    .trim()
    .slice(0, LIMITE_DO_MOTIVO);
}

/** Plain text from a simple field, in comment format. */
function buildTextoSimples(prefixo: string, motivo: string) {
  const texto = motivo ? `${prefixo} ${motivo}` : prefixo;
  const escapado = texto.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return { html: `<p>${escapado}</p>`, texto };
}

// ── The four actions ──────────────────────────────────────────────────────────

/** New interaction: the customer replies to a request in progress. */
export async function createInteracao(conta: ContaDoPortal, issueId: string, corpo: Corpo, headers?: Cabecalhos) {
  const solicitacao = await findSolicitacaoDaConta(conta, issueId);
  requireAcao(solicitacao, "responder");
  const texto = readTextoDaInteracao(corpo.texto_html);
  if (!texto) throw buildErrosDeCampo([{ path: "texto_html", message: "Write your reply." }]);

  const comentario = await saveComentarioDoCliente(solicitacao, TIPOS_DE_INTERACAO.INTERACAO, texto);
  recordAcaoDoCliente(solicitacao, "responder", headers, {
    comentario_id: comentario.id,
    caracteres: texto.texto.length,
  });
  return {
    id: comentario.id,
    autor: "cliente" as const,
    tipo: TIPOS_DE_INTERACAO.INTERACAO,
    nome: conta.name,
    texto_html: comentario.commentHtml,
    enviada_em: comentario.createdAt.toISOString(),
  };
}

/**
 * "I already solved it": the ticket goes to Concluído and the request is fulfilled.
 *
 * The team's reply is dismissed in the same step (mark from
 * `@modules/portal/resposta`): the customer said it is solved, and chasing a
 * response from the team after that would be noise.
 */
export async function closeSolicitacao(conta: ContaDoPortal, issueId: string, corpo: Corpo, headers?: Cabecalhos) {
  const solicitacao = await findSolicitacaoDaConta(conta, issueId);
  requireAcao(solicitacao, "encerrar");
  const destino = requireEstado(pickEstadoDeEncerramento(await findEstadosDoProjeto(solicitacao.chamado.projectId)));
  const motivo = readMotivo(corpo);

  await moveChamado(solicitacao.chamado, destino, "closed by the customer in the portal");
  await prisma.issueActivity.create({
    data: {
      issueId: solicitacao.chamado.id,
      workspaceId: solicitacao.chamado.workspaceId,
      projectId: solicitacao.chamado.projectId,
      actorId: null,
      verb: "updated",
      field: MARCA_DA_RESPOSTA,
      newValue: DISPENSADA,
      oldValue: "closed by the customer",
      comment: "the customer closed the request",
      epoch: Date.now(),
    },
  });
  await saveComentarioDoCliente(
    solicitacao,
    TIPOS_DE_INTERACAO.ENCERRAMENTO,
    buildTextoSimples("I closed the request.", motivo)
  );
  recordAcaoDoCliente(solicitacao, "encerrar", headers, { estado: destino.name });
  return readSolicitacaoAtualizada(conta, issueId);
}

/**
 * Reopens the completed request, with a mandatory reason.
 *
 * The current reply and rating become history: the next completion asks for
 * a team reply and a customer rating again.
 */
export async function reopenSolicitacao(conta: ContaDoPortal, issueId: string, corpo: Corpo, headers?: Cabecalhos) {
  const solicitacao = await findSolicitacaoDaConta(conta, issueId);
  requireAcao(solicitacao, "reabrir");
  const motivo = readMotivo(corpo);
  if (!motivo)
    throw buildErrosDeCampo([{ path: "motivo", message: "Tell us why the request needs to be reopened." }]);
  const destino = requireEstado(pickEstadoDeReabertura(await findEstadosDoProjeto(solicitacao.chamado.projectId)));

  await prisma.$transaction(async (tx) => {
    await archiveRespostaVigente(tx, solicitacao.chamado.id);
    await tx.portalEvaluation.updateMany({
      where: { issueId: solicitacao.chamado.id, supersededAt: null },
      data: { supersededAt: new Date() },
    });
  });
  await moveChamado(solicitacao.chamado, destino, "reopened by the customer in the portal");
  await saveComentarioDoCliente(
    solicitacao,
    TIPOS_DE_INTERACAO.REABERTURA,
    buildTextoSimples("I reopened the request:", motivo)
  );
  recordAcaoDoCliente(solicitacao, "reabrir", headers, { estado: destino.name });
  return readSolicitacaoAtualizada(conta, issueId);
}

/** Rating of the service, one per completion. */
export async function saveAvaliacao(conta: ContaDoPortal, issueId: string, corpo: Corpo, headers?: Cabecalhos) {
  const solicitacao = await findSolicitacaoDaConta(conta, issueId);
  requireAcao(solicitacao, "avaliar");
  const avaliacao = readAvaliacao(corpo);
  const { chamado } = solicitacao;

  await prisma.portalEvaluation.create({
    data: {
      workspaceId: chamado.workspaceId,
      projectId: chamado.projectId,
      issueId: chamado.id,
      accountId: conta.id,
      serviceRating: avaliacao.notaAtendimento,
      expectation: avaliacao.expectativa,
      comment: avaliacao.comentario,
    },
  });
  publishRealtime(chamado.workspaceId, {
    entity: "issue",
    action: "update",
    project_id: chamado.projectId,
    id: chamado.id,
  });
  recordAcaoDoCliente(solicitacao, "avaliar", headers, {
    nota_atendimento: avaliacao.notaAtendimento,
    expectativa: avaliacao.expectativa,
  });
  return readSolicitacaoAtualizada(conta, issueId);
}
