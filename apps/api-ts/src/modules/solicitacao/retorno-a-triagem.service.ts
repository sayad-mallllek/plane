/**
 * The request goes back to Quality triage, with the reason:
 *
 *  - "Not served": Service says the customer was not served after
 *    Quality completed the ticket;
 *  - "Reopen": the customer did not accept the refusal (11/23/2026).
 *
 * In both, the ticket returns to Triage and the request to Pending, the
 * reason becomes a comment and Quality is notified in the bell. The ticket returns with
 * high priority and marked as returned (`devolvidoEm`): it comes first in the
 * list, with an outline and a label, until Quality decides again. Rules in
 * `atendimento-da-solicitacao.rules.ts` and `reabertura-da-solicitacao.rules.ts`.
 */
import prisma from "@db";
import { STATUS_PENDENTE, buildComentarioDoNaoAtendido } from "@modules/solicitacao/atendimento-da-solicitacao.rules";
import type { MotivoEscrito } from "@modules/solicitacao/motivo-escrito.rules";
import { buildComentarioDaReabertura } from "@modules/solicitacao/reabertura-da-solicitacao.rules";
import { buildMudancaDeEtapa, diffChange, recordActivities, type ActivityChange } from "@utils/activity";
import { readPrioridadeDoDevolvido } from "@modules/solicitacao/devolucao-a-triagem.rules";
import { markChamadoNaoLido } from "@utils/chamado-nao-lido";
import { findTriageState } from "@utils/intake";
import { notifyQualidadeDoRetorno, type RetornoATriagem } from "@utils/notifications";
import { publishRealtime } from "@utils/realtime";

/** The comment each return leaves on the ticket. */
const COMENTARIO_DO_RETORNO: Record<RetornoATriagem, (motivo: MotivoEscrito) => MotivoEscrito> = {
  nao_atendido: buildComentarioDoNaoAtendido,
  reaberta: buildComentarioDaReabertura,
};

type Retorno = {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string;
  motivo: MotivoEscrito;
  retorno: RetornoATriagem;
};

export async function saveRetornoATriagem(pedido: Retorno): Promise<void> {
  const { workspaceId, projectId, issueId, actorId, motivo, retorno } = pedido;
  const antes = await prisma.issue.findUniqueOrThrow({
    where: { id: issueId },
    include: { state: { select: { group: true, name: true } } },
  });
  const triagem = await findTriageState(projectId);
  if (!triagem) throw new Error("System has no triage stage.");
  const comentario = COMENTARIO_DO_RETORNO[retorno](motivo);
  const prioridade = readPrioridadeDoDevolvido(antes.priority);

  await prisma.$transaction([
    prisma.issue.update({
      where: { id: issueId },
      data: {
        stateId: triagem.id,
        completedAt: null,
        updatedById: actorId,
        priority: prioridade,
        devolvidoEm: new Date(),
      },
    }),
    // Counts again as resolved and not seen once it is completed again.
    prisma.intakeIssue.updateMany({
      where: { issueId, deletedAt: null },
      data: { status: STATUS_PENDENTE, vistoPeloSolicitanteEm: null },
    }),
    prisma.issueComment.create({
      data: {
        issueId,
        projectId,
        workspaceId,
        actorId,
        createdById: actorId,
        commentHtml: comentario.html,
        commentStripped: comentario.texto,
        access: "INTERNAL",
      },
    }),
  ]);

  const mudancas = [
    await buildMudancaDeEtapa(antes, triagem.id),
    diffChange("priority", antes.priority, prioridade, "updated the priority"),
  ].filter((mudanca): mudanca is ActivityChange => mudanca !== null);
  if (mudancas.length) await recordActivities({ issueId, workspaceId, projectId, actorId }, mudancas);
  await markChamadoNaoLido({ issueId, actorId });
  await notifyQualidadeDoRetorno({
    workspaceId,
    projectId,
    issueId,
    actorId,
    issueName: antes.name,
    motivo: motivo.texto,
    retorno,
  });

  publishRealtime(workspaceId, {
    entity: "intake",
    action: "update",
    project_id: projectId,
    id: issueId,
    issue_id: issueId,
    actor: actorId,
  });
  publishRealtime(workspaceId, {
    entity: "issue",
    action: "update",
    project_id: projectId,
    id: issueId,
    actor: actorId,
  });
}
