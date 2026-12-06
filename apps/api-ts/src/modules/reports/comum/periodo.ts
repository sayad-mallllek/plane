/**
 * Report period in Brasília time. The database stores UTC, but the
 * week, month and year of the report are the operator's: a ticket from 10pm on
 * 12/31 still belongs to the year that is ending (same rule as the yearly number).
 *
 * Brasília is a fixed UTC-3 since 2019 (no daylight saving time).
 */
export const FUSO_BRASILIA_MS = 3 * 3_600_000;
const DIA_MS = 86_400_000;

export type Periodo = { inicio: Date; fim: Date };

/** The instant seen as a Brasília clock (the UTC fields become the local ones). */
export const toBrasilia = (d: Date) => new Date(d.getTime() - FUSO_BRASILIA_MS);

/** Brasília clock back to the UTC instant. */
export const fromBrasilia = (d: Date) => new Date(d.getTime() + FUSO_BRASILIA_MS);

/** Monday 00:00 to Sunday 23:59:59.999, in Brasília. */
export function resolveSemanaAtual(agora: Date): Periodo {
  const local = toBrasilia(agora);
  const diasDesdeSegunda = (local.getUTCDay() + 6) % 7;
  const segunda = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - diasDesdeSegunda);
  return { inicio: fromBrasilia(new Date(segunda)), fim: fromBrasilia(new Date(segunda + 7 * DIA_MS - 1)) };
}

/** January 1st of the current year until now, in Brasília. */
export function resolveAnoAtual(agora: Date): Periodo {
  const local = toBrasilia(agora);
  return { inicio: fromBrasilia(new Date(Date.UTC(local.getUTCFullYear(), 0, 1))), fim: agora };
}

/** The last 12 months (the current one and the 11 before it), in Brasília. */
export function resolveUltimos12Meses(agora: Date): Periodo {
  const local = toBrasilia(agora);
  return { inicio: fromBrasilia(new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 11, 1))), fim: agora };
}

/** The requested period; the missing side comes from the report default. */
export function resolvePeriodo(pedido: { dateFrom?: Date; dateTo?: Date }, padrao: () => Periodo): Periodo {
  const base = padrao();
  return { inicio: pedido.dateFrom ?? base.inicio, fim: pedido.dateTo ?? base.fim };
}

export const isNoPeriodo = (d: Date | null | undefined, p: Periodo): d is Date => !!d && d >= p.inicio && d <= p.fim;
