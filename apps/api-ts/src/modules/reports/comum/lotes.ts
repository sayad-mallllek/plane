/**
 * Batched queries for large id lists.
 *
 * A `where: { id: { in: ids } }` with tens of thousands of ids blows past the
 * Postgres parameter limit (Prisma returns P2029). With "situation =
 * all" the reports exceed 50 thousand tickets, so every query by list
 * of ids goes through here.
 */

export const TAMANHO_DO_LOTE = 5_000;

export async function findEmLotes<I, T>(
  ids: readonly I[],
  tamanho: number,
  consulta: (lote: I[]) => Promise<T[]>
): Promise<T[]> {
  const resultado: T[] = [];
  for (let inicio = 0; inicio < ids.length; inicio += tamanho) {
    resultado.push(...(await consulta(ids.slice(inicio, inicio + tamanho))));
  }
  return resultado;
}
