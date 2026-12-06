/**
 * Ordering of the ticket listings.
 *
 * The front sends `order_by` in the Django vocabulary (`-created_at`,
 * `estimate_point__key`, …) and each listing translated that with its own map,
 * each covering a different handful of fields. Result: `estimate_point__key`
 * — which the shared types already declared — did not sort anywhere.
 *
 * Single map of strategies: adding an ordering is adding a line.
 * Whatever is not in the map falls back to the caller's default, instead of becoming a
 * nonexistent field and breaking the query.
 */

type Direcao = "asc" | "desc";
type Ordenacao = Record<string, unknown>;

/** Each key (without the "-") knows how to build its `orderBy` from the direction. */
const ORDENACOES: Record<string, (dir: Direcao) => Ordenacao> = {
  created_at: (dir) => ({createdAt: dir}),
  updated_at: (dir) => ({updatedAt: dir}),
  completed_at: (dir) => ({completedAt: dir}),
  start_date: (dir) => ({startDate: dir}),
  target_date: (dir) => ({targetDate: dir}),
  priority: (dir) => ({priority: dir}),
  name: (dir) => ({name: dir}),
  sort_order: (dir) => ({sortOrder: dir}),
  sequence_id: (dir) => ({sequenceId: dir}),
  state__name: (dir) => ({state: {name: dir}}),
  // The scale is ordinal: whoever sorts by estimate wants the order of the points
  // (`key`), not the alphabetical order of the label ("G" before "M" before "P").
  estimate_point__key: (dir) => ({estimatePoint: {key: dir}}),
};

/**
 * Translates `order_by` to the Prisma `orderBy`. `padrao` is used when the
 * parameter comes empty or with a field we do not know how to sort.
 */
export function resolverOrdenacao(orderBy: unknown, padrao: Ordenacao): Ordenacao {
  const bruto = typeof orderBy === "string" ? orderBy.trim() : "";
  if (!bruto) return padrao;
  const dir: Direcao = bruto.startsWith("-") ? "desc" : "asc";
  const montar = ORDENACOES[bruto.replace(/^-/, "")];
  return montar ? montar(dir) : padrao;
}
