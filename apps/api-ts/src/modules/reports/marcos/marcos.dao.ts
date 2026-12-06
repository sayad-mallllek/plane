/**
 * Milestones-by-stage DAO: stage history (`issue_activities` field=state),
 * assignments and the group of each stage by name. Data access only; the rules of the
 * milestones live in `marcos.ts`. The "time in each stage" report reads the same history.
 */
import prisma from "@db";
import { findEmLotes, TAMANHO_DO_LOTE } from "@modules/reports/comum/lotes";
import type { Atribuicao, GrupoDaEtapa, TransicaoDeEtapa } from "@modules/reports/marcos/marcos";

function groupPorChamado<L extends { issueId: string }, T>(linhas: L[], map: (linha: L) => T): Map<string, T[]> {
  const porChamado = new Map<string, T[]>();
  for (const linha of linhas) porChamado.set(linha.issueId, [...(porChamado.get(linha.issueId) ?? []), map(linha)]);
  return porChamado;
}

/** Stage history per ticket, from oldest to newest. */
export async function findTransicoesDeEtapa(issueIds: string[]): Promise<Map<string, TransicaoDeEtapa[]>> {
  if (!issueIds.length) return new Map();
  const linhas = await findEmLotes(issueIds, TAMANHO_DO_LOTE, (lote) =>
    prisma.issueActivity.findMany({
      where: { issueId: { in: lote }, field: "state", deletedAt: null },
      select: { issueId: true, oldValue: true, newValue: true, createdAt: true, actorId: true },
      orderBy: { createdAt: "asc" },
    })
  );
  return groupPorChamado(linhas, (l) => ({ de: l.oldValue, para: l.newValue, em: l.createdAt, por: l.actorId }));
}

/**
 * Assignments per ticket and the current assignees. The assignments include
 * links already undone: "assigned" is when the ticket first got an owner,
 * even if the owner changed later.
 */
export async function findAtribuicoes(issueIds: string[]) {
  if (!issueIds.length)
    return { atribuicoes: new Map<string, Atribuicao[]>(), responsaveis: new Map<string, string[]>() };
  const linhas = await findEmLotes(issueIds, TAMANHO_DO_LOTE, (lote) =>
    prisma.issueAssignee.findMany({
      where: { issueId: { in: lote } },
      select: { issueId: true, assigneeId: true, createdAt: true, deletedAt: true },
      orderBy: { createdAt: "asc" },
    })
  );
  const atuais = groupPorChamado(
    linhas.filter((l) => !l.deletedAt),
    (l) => l.assigneeId
  );
  return {
    atribuicoes: groupPorChamado(linhas, (l): Atribuicao => ({ usuarioId: l.assigneeId, em: l.createdAt })),
    responsaveis: new Map([...atuais].map(([issueId, ids]) => [issueId, [...new Set(ids)]])),
  };
}

/** Group of each stage by name, from the workspace stages (the history only stores the name). */
export async function findGrupoDaEtapa(workspaceId: string): Promise<GrupoDaEtapa> {
  const etapas = await prisma.state.findMany({ where: { workspaceId }, select: { name: true, group: true } });
  const grupos = new Map<string, string>();
  for (const etapa of etapas) if (!grupos.has(etapa.name)) grupos.set(etapa.name, etapa.group);
  return (nome) => (nome ? (grupos.get(nome) ?? null) : null);
}
