/**
 * The requests the customer opened in the portal.
 *
 * Opening a request here is the SAME path as the product's `POST /inbox-issues/`:
 * it starts in triage, enters the project inbox and the team
 * decides. The only differences are the origin (`source: "portal"`) and the fact that there is no
 * Plane user behind it: `createdById` stays null, and whoever opened it is in
 * `portal_requests`.
 *
 * The customer reads only what they opened themselves. There is deliberately no filter by project
 * or by entity in this read: the link to the account is the only
 * key, and it is what keeps a request from leaking to the wrong customer.
 */

import prisma from "@db";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { buildInicioDaSolicitacao, findOrCreateIntake, findTriageState } from "@utils/intake";
import { notifyAtendimentoDeNovaSolicitacao } from "@utils/notifications";
import { STATUS_NO_ATENDIMENTO } from "@modules/solicitacao/no-atendimento.rules";
import { publishRealtime } from "@utils/realtime";
import { nextSequenceId } from "@utils/sequence";
import type { ContaDoPortal } from "@modules/portal/conta";
import { isUuid } from "@modules/portal/conta";
import { anexoDoChamado } from "@modules/portal/anexos";
import { AVALIACAO_VIGENTE_INCLUDE, serializarAvaliacao } from "@modules/portal/avaliacao";
import { CONVERSA_INCLUDE, filterRespostaVigente, serializarConversa } from "@modules/portal/conversa";
import { readAcoesDoCliente } from "@modules/portal/regras-do-cliente";
import { serializarResposta } from "@modules/portal/resposta";
import { situacaoDaSolicitacao } from "@modules/portal/situacao";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

/** Where it came from, so the team can tell it apart from one opened by the team. */
const ORIGEM = "portal";

const LIMITE = { titulo: 250 } as const;

export const SOLICITACAO_INCLUDE = {
  account: { select: { name: true } },
  issue: {
    include: {
      state: { select: { name: true, group: true, color: true, isTriage: true } },
      project: { select: { name: true, identifier: true } },
      intakeIssues: { where: { deletedAt: null }, select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      // The conversation with the customer: what they wrote and the team's replies.
      // See @modules/portal/conversa.
      comments: CONVERSA_INCLUDE,
      portalEvaluations: AVALIACAO_VIGENTE_INCLUDE,
      // Os arquivos que o cliente anexou. Ver @modules/portal/anexos.
      attachments: {
        where: { deletedAt: null },
        select: { id: true, attributes: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      },
    },
  },
} as const;

function texto(valor: unknown, limite: number): string {
  return String(valor ?? "")
    .trim()
    .slice(0, limite);
}

/** The ticket as the customer sees it: no assignee, no label, no internal history. */
export function serializar(pedido: any) {
  const chamado = pedido.issue;
  const intakeStatus = chamado.intakeIssues[0]?.status ?? -2;
  const situacao = situacaoDaSolicitacao({ intakeStatus, estado: chamado.state });
  const avaliacao = chamado.portalEvaluations?.[0];
  return {
    id: chamado.id,
    codigo: `${chamado.project?.identifier ?? ""}-${chamado.sequenceId}`,
    titulo: chamado.name,
    sistema: chamado.project?.name ?? "",
    descricao_html: chamado.descriptionHtml ?? "<p></p>",
    situacao: situacao.rotulo,
    grupo: situacao.grupo,
    resposta: serializarResposta(filterRespostaVigente(chamado.comments)),
    interacoes: serializarConversa(chamado.comments, pedido.account?.name ?? ""),
    avaliacao: serializarAvaliacao(avaliacao),
    acoes: readAcoesDoCliente({ intakeStatus, grupo: chamado.state?.group ?? "triage", avaliada: Boolean(avaliacao) }),
    anexos: (chamado.attachments ?? []).map(anexoDoChamado),
    aberta_em: chamado.createdAt?.toISOString() ?? null,
    atualizada_em: chamado.updatedAt?.toISOString() ?? null,
  };
}

export type NovaSolicitacao = { titulo: unknown; descricao_html: unknown };

/**
 * Opens the request in the chosen system's triage.
 *
 * `sistema` already comes checked by `sistemaLiberado`: access is decided earlier,
 * and nothing here asks whether it is allowed.
 */
export async function abrirSolicitacao(
  conta: ContaDoPortal,
  sistema: { id: string; workspaceId: string },
  dados: NovaSolicitacao,
  headers?: Record<string, string | undefined>
) {
  const titulo = texto(dados.titulo, LIMITE.titulo);
  // The text comes from an editor in the CUSTOMER's browser: it only goes in after being sanitized.
  const descricaoHtml = limparTextoDoCliente(dados.descricao_html);
  const triagem = await findTriageState(sistema.id);

  const pedido = await prisma.$transaction(async (tx) => {
    const chamado = await tx.issue.create({
      data: {
        projectId: sistema.id,
        workspaceId: sistema.workspaceId,
        sequenceId: await nextSequenceId(tx, sistema.id),
        name: titulo,
        stateId: triagem?.id ?? null,
        descriptionHtml: descricaoHtml,
        descriptionStripped: textoSemMarcacao(descricaoHtml),
        startDate: buildInicioDaSolicitacao(),
        // Nobody on the team opened this: whoever opened it is in `portal_requests`.
        createdById: null,
        entityId: conta.entityId,
      },
    });
    const intake = await findOrCreateIntake(sistema.id, sistema.workspaceId);
    await tx.intakeIssue.create({
      data: {
        intakeId: intake.id,
        issueId: chamado.id,
        workspaceId: sistema.workspaceId,
        projectId: sistema.id,
        // Starts with Service, which forwards it to triage or closes it there.
        status: STATUS_NO_ATENDIMENTO,
        source: ORIGEM,
      },
    });
    await tx.portalRequest.create({ data: { accountId: conta.id, issueId: chamado.id } });
    return tx.portalRequest.findFirstOrThrow({ where: { issueId: chamado.id }, include: SOLICITACAO_INCLUDE });
  });

  const chamado = pedido.issue;
  await notifyAtendimentoDeNovaSolicitacao({
    workspaceId: sistema.workspaceId,
    projectId: sistema.id,
    issueId: chamado.id,
    actorId: null,
    issueName: chamado.name,
  });
  publishRealtime(sistema.workspaceId, {
    entity: "intake",
    action: "create",
    project_id: sistema.id,
    id: chamado.id,
    issue_id: chamado.id,
  });
  publishRealtime(sistema.workspaceId, { entity: "issue", action: "create", project_id: sistema.id, id: chamado.id });
  recordAudit({
    workspaceId: sistema.workspaceId,
    entity: AUDIT_ENTITIES.INTAKE,
    entityId: chamado.id,
    action: AUDIT_ACTIONS.CREATE,
    actor: { id: conta.id, email: conta.email },
    headers,
    metadata: { origem: ORIGEM, project_id: sistema.id, name: chamado.name },
  });

  return serializar(pedido);
}

/** Everything the account opened, from newest to oldest. */
export async function solicitacoesDaConta(conta: ContaDoPortal) {
  const pedidos = await prisma.portalRequest.findMany({
    where: { accountId: conta.id, issue: { deletedAt: null } },
    include: SOLICITACAO_INCLUDE,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return pedidos.map(serializar);
}

/**
 * The ticket behind the request, when it really belongs to that account.
 *
 * It is the ownership check used by whoever needs to write something to the ticket
 * (an attachment, for example) rather than the text the customer reads. `null` here too
 * when it is not theirs: saying "403" would confirm that the request exists.
 */
export async function chamadoDaConta(
  conta: ContaDoPortal,
  issueId: string
): Promise<{ issueId: string; projectId: string; workspaceId: string } | null> {
  if (!isUuid(issueId)) return null;
  const pedido = await prisma.portalRequest.findFirst({
    where: { accountId: conta.id, issueId, issue: { deletedAt: null } },
    select: { issue: { select: { id: true, projectId: true, workspaceId: true } } },
  });
  if (!pedido?.issue) return null;
  return { issueId: pedido.issue.id, projectId: pedido.issue.projectId, workspaceId: pedido.issue.workspaceId };
}

/** A request of the account. `null` when it is not theirs, and not 403, which would confirm it exists. */
export async function solicitacaoDaConta(conta: ContaDoPortal, issueId: string) {
  if (!isUuid(issueId)) return null;
  const pedido = await prisma.portalRequest.findFirst({
    where: { accountId: conta.id, issueId, issue: { deletedAt: null } },
    include: SOLICITACAO_INCLUDE,
  });
  return pedido ? serializar(pedido) : null;
}
