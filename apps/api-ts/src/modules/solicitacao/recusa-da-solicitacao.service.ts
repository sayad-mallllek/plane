/**
 * After refusing: the reason becomes a comment on the ticket and whoever opened the
 * request is notified in the bell. Refusal used to be silent and Service
 * did not know what to tell the customer.
 */
import prisma from "@db";
import type { MotivoEscrito } from "@modules/solicitacao/motivo-escrito.rules";
import { buildComentarioDaRecusa } from "@modules/solicitacao/recusa-da-solicitacao.rules";
import { markChamadoNaoLido } from "@utils/chamado-nao-lido";
import { notifyRecusaDaSolicitacao } from "@utils/notifications";
import { publishRealtime } from "@utils/realtime";

type Recusa = { workspaceId: string; projectId: string; issueId: string; actorId: string; motivo: MotivoEscrito };

/** Who opened it: the triage record stores it; an old request only has the ticket creator. */
const findQuemAbriu = async (issueId: string): Promise<string | null> => {
  const [triagem, chamado] = await Promise.all([
    prisma.intakeIssue.findFirst({ where: { issueId, deletedAt: null }, select: { createdById: true } }),
    prisma.issue.findFirst({ where: { id: issueId }, select: { createdById: true, name: true } }),
  ]);
  return triagem?.createdById ?? chamado?.createdById ?? null;
};

export async function saveRecusaDaSolicitacao(recusa: Recusa): Promise<void> {
  const { workspaceId, projectId, issueId, actorId, motivo } = recusa;
  const comentario = buildComentarioDaRecusa(motivo);
  const criado = await prisma.issueComment.create({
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
  });
  await markChamadoNaoLido({ issueId, actorId });
  publishRealtime(workspaceId, {
    entity: "comment",
    action: "create",
    project_id: projectId,
    issue_id: issueId,
    id: criado.id,
    actor: actorId,
  });

  const quemAbriu = await findQuemAbriu(issueId);
  if (!quemAbriu || quemAbriu === actorId) return;
  const chamado = await prisma.issue.findFirstOrThrow({ where: { id: issueId }, select: { name: true } });
  await notifyRecusaDaSolicitacao({
    workspaceId,
    projectId,
    issueId,
    actorId,
    receiverId: quemAbriu,
    issueName: chamado.name,
    motivo: motivo.texto,
  });
}
