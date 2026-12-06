/**
 * The Request/Triage menu count and the seen mark of whoever opened the request.
 *
 * Counts the requests the person opened themselves that are already resolved and that they
 * have not seen yet (`FILTRO_RESOLVIDA_NAO_VISTA`), in any system of the workspace:
 * it is their request, no link to the system required. Opening the resolved
 * request records the seen mark; only whoever opened it can mark it, and marking again changes nothing.
 */
import prisma from "@db";
import { FILTRO_RESOLVIDA_NAO_VISTA, isResolvidaNaoVista } from "@utils/situacao-da-solicitacao";

export type ResumoDaTriagem = { resolvidas_nao_vistas: number };

export async function readResumoDaTriagem(workspaceId: string, userId: string): Promise<ResumoDaTriagem> {
  const resolvidas = await prisma.intakeIssue.count({
    where: {
      workspaceId,
      createdById: userId,
      deletedAt: null,
      issue: { deletedAt: null },
      ...FILTRO_RESOLVIDA_NAO_VISTA,
    },
  });
  return { resolvidas_nao_vistas: resolvidas };
}

const findSolicitacaoDoChamado = (workspaceId: string, issueId: string) =>
  prisma.intakeIssue.findFirst({
    where: { workspaceId, issueId, deletedAt: null },
    select: {
      id: true,
      createdById: true,
      status: true,
      vistoPeloSolicitanteEm: true,
      issue: { select: { state: { select: { group: true } } } },
    },
  });

/**
 * Whoever opened the request has seen it. Only records when it is already resolved: a seen mark
 * given before completion would hide the completion from the menu.
 */
export async function markVistoPeloSolicitante(
  workspaceId: string,
  issueId: string,
  userId: string
): Promise<ResumoDaTriagem> {
  const solicitacao = await findSolicitacaoDoChamado(workspaceId, issueId);
  if (!solicitacao) throw { status: 404, message: "Request not found." };
  if (solicitacao.createdById !== userId)
    throw { status: 403, message: "Only whoever opened the request can mark it as seen." };

  const isPendenteDeVisto = isResolvidaNaoVista({
    status: solicitacao.status,
    grupoDaEtapa: solicitacao.issue?.state?.group ?? null,
    vistoPeloSolicitanteEm: solicitacao.vistoPeloSolicitanteEm,
  });
  if (isPendenteDeVisto)
    await prisma.intakeIssue.update({ where: { id: solicitacao.id }, data: { vistoPeloSolicitanteEm: new Date() } });
  return readResumoDaTriagem(workspaceId, userId);
}
