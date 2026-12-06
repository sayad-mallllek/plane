/**
 * Creates the request from an ombudsman record: it starts In service (No atendimento),
 * assigned to the chosen agent, with the ombudsman report in the description and its
 * entity. The ombudsman record keeps the link and now shows the process.
 * Rules in `solicitacao-da-ouvidoria.rules.ts`.
 */
import prisma from "@db";
import { ouvidoriaDao } from "@modules/ouvidoria/ouvidoria.dao";
import {
  MENSAGEM_JA_TEM_SOLICITACAO,
  buildDescricaoDaOuvidoria,
  buildTituloDaOuvidoria,
  requireAtendente,
} from "@modules/ouvidoria/solicitacao-da-ouvidoria.rules";
import { isUuid } from "@modules/portal/conta";
import { DomainError, NotFoundError } from "@utils/erro-de-dominio";
import { createFieldError } from "@utils/field-error";
import { createSolicitacao, requireSistemaDoEspaco } from "@utils/intake";
import { EProjectAction, resolveMemberRole, roleCan } from "@utils/permission-checks";

type Pedido = {
  workspaceId: string;
  ouvidoriaId: string;
  user: { id: string; email?: string | null };
  corpo: { project_id?: unknown; atendente_id?: unknown; titulo?: unknown };
  headers?: Record<string, string | undefined>;
};

/** The agent must be an active workspace member with the action to open a request. */
const isAtendenteValido = async (workspaceId: string, atendenteId: unknown): Promise<boolean> => {
  if (typeof atendenteId !== "string" || !isUuid(atendenteId)) return false;
  const membro = await prisma.workspaceMember.findFirst({
    where: { workspaceId, memberId: atendenteId, isActive: true, deletedAt: null },
  });
  if (!membro) return false;
  return roleCan(await resolveMemberRole(workspaceId, membro as any), EProjectAction.INTAKE_CREATE);
};

export async function createSolicitacaoDaOuvidoria(pedido: Pedido): Promise<{ issue_id: string }> {
  const { workspaceId, ouvidoriaId, user, corpo, headers } = pedido;
  const ouvidoria = await ouvidoriaDao.findOne(workspaceId, ouvidoriaId);
  if (!ouvidoria) throw new NotFoundError("Ombudsman record not found.");
  if (ouvidoria.solicitacaoIssueId) throw new DomainError(MENSAGEM_JA_TEM_SOLICITACAO, 409);

  const projectId = typeof corpo.project_id === "string" ? corpo.project_id : "";
  if (!isUuid(projectId)) throw createFieldError("project_id", "Choose the system.");
  await requireSistemaDoEspaco(projectId, workspaceId);
  requireAtendente(await isAtendenteValido(workspaceId, corpo.atendente_id));

  const issue = await createSolicitacao({
    workspaceId,
    projectId,
    user,
    name: buildTituloDaOuvidoria(ouvidoria, corpo.titulo),
    descriptionHtml: buildDescricaoDaOuvidoria(ouvidoria),
    entityId: ouvidoria.entityId,
    atendenteId: corpo.atendente_id as string,
    externalSource: "ouvidoria",
    externalId: ouvidoria.id,
    headers,
    auditMetadata: { origem: "ouvidoria", ouvidoria_id: ouvidoria.id },
  });
  await ouvidoriaDao.linkSolicitacao(ouvidoria.id, issue.id);
  return { issue_id: issue.id };
}
