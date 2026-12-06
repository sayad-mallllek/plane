/**
 * Rules of the "Tickets by user" screen (milestones-by-user report).
 *
 * The API returns, per person, the totals and only a SAMPLE of the most recent
 * tickets: in production there are tens of thousands of tickets, and assembling everything at
 * once froze the browser. A person's full list comes paginated from
 * `milestones-by-user/:userId/`. Only the calculations and labels live here; pure.
 */

/** Same default as the API (`per_page`). */
export const TAMANHO_DA_PAGINA = 50;

export type TUsuarioDoAnalitico = {
  user_id?: string;
  name?: string;
  total?: number;
  chamados_total?: number;
  abertos?: number;
  encerrados?: number;
  chamados: unknown[];
};

/** How many tickets the person has in the filter, even if the sample brings fewer. */
export const readTotalDoUsuario = (u: TUsuarioDoAnalitico) => u.chamados_total ?? u.total ?? u.chamados.length;

/** Is any ticket outside the sample? Only then is it worth offering the full list. */
export const isAmostraParcial = (u: TUsuarioDoAnalitico) => readTotalDoUsuario(u) > u.chamados.length;

export const buildRotuloVerTodos = (u: TUsuarioDoAnalitico) => `View all ${readTotalDoUsuario(u)} tickets`;

export const buildRotuloDaAmostra = (u: TUsuarioDoAnalitico) =>
  `Showing the ${u.chamados.length} most recent tickets of ${readTotalDoUsuario(u)}.`;

export function buildResumoDoUsuario(u: TUsuarioDoAnalitico) {
  const total = `${readTotalDoUsuario(u)} ticket(s)`;
  if (u.abertos === undefined || u.encerrados === undefined) return total;
  return `${total} · ${u.abertos} open · ${u.encerrados} closed`;
}

export type TPaginacao = {
  pagina: number;
  totalPaginas: number;
  temAnterior: boolean;
  temProxima: boolean;
  rotulo: string;
};

export function buildPaginacao(total: number, pagina: number, porPagina = TAMANHO_DA_PAGINA): TPaginacao {
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  return {
    pagina,
    totalPaginas,
    temAnterior: pagina > 1,
    temProxima: pagina < totalPaginas,
    rotulo: `Page ${pagina} of ${totalPaginas}`,
  };
}
