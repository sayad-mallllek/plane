/**
 * Estimate points — reading and summing.
 *
 * `EstimatePoint.value` is text because an estimate can be by category
 * ("P", "M", "G") instead of by number. Summing points therefore only makes sense
 * over what is numeric: the rest enters the sum as zero, never as NaN.
 *
 * Not to be confused with the `Issue.point` column, a loose number inherited from the SAC that
 * still exists and has no relation to estimates.
 */
import prisma from "@db";

/** Numeric value of an estimate point; 0 when it is a category or empty. */
export function pontosDoValor(valor?: string | null): number {
  if (valor === undefined || valor === null) return 0;
  const numero = Number(String(valor).replace(",", ".").trim());
  return Number.isFinite(numero) ? numero : 0;
}

/** Sums the points of a list of values, ignoring categories. */
export function somarValores(valores: Array<string | null | undefined>): number {
  return valores.reduce<number>((total, valor) => total + pontosDoValor(valor), 0);
}

export type PontoDeEstimativa = {id: string; value: string; key: number; tipo: string};

/**
 * Resolves the estimate point, requiring that it belong to an estimate OF THE
 * SAME project. Returns `null` when the point does not exist or is from another project
 * — accepting a foreign id would leave the ticket pointing to a scale that
 * the project screen cannot even display.
 */
export async function pontoDoProjeto(projectId: string, pointId: string): Promise<PontoDeEstimativa | null> {
  const ponto = await prisma.estimatePoint.findFirst({
    where: {id: pointId, deletedAt: null, estimate: {projectId, deletedAt: null}},
    select: {id: true, value: true, key: true, estimate: {select: {type: true}}},
  });
  if (!ponto) return null;
  return {id: ponto.id, value: ponto.value, key: ponto.key, tipo: ponto.estimate?.type ?? "points"};
}

/**
 * Activity field, in the format the history screen understands:
 * `estimate_points` / `estimate_categories` (see activity-list.tsx in the web app).
 */
export function campoDeAtividade(tipo?: string | null): string {
  return tipo ? `estimate_${tipo}` : "estimate_point";
}

/** Sums the points of the tickets matching the given Prisma filter. */
export async function somarPontosDosChamados(where: Record<string, unknown>): Promise<number> {
  const chamados = await prisma.issue.findMany({
    where: {...where, estimatePointId: {not: null}},
    select: {estimatePoint: {select: {value: true}}},
  });
  return somarValores(chamados.map((c) => c.estimatePoint?.value));
}
