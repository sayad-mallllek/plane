/**
 * Analytical hours per analyst (`listar_relatorio_semanal_horas.php` of the service desk):
 * each person's time entries, from the one who logged most to the one who logged least, each
 * group in date order. Pure.
 */
export type LancamentoDeHoras = { id: string; usuarioId: string; minutos: number; data: Date };

export function groupLancamentosPorAnalista<T extends LancamentoDeHoras>(lancamentos: T[]) {
  const porAnalista = new Map<string, T[]>();
  for (const lancamento of lancamentos) {
    porAnalista.set(lancamento.usuarioId, [...(porAnalista.get(lancamento.usuarioId) ?? []), lancamento]);
  }
  return [...porAnalista.entries()]
    .map(([usuarioId, lista]) => ({
      usuarioId,
      minutos: lista.reduce((soma, l) => soma + l.minutos, 0),
      lancamentos: lista.toSorted((a, b) => a.data.getTime() - b.data.getTime()),
    }))
    .toSorted((a, b) => b.minutos - a.minutos);
}
