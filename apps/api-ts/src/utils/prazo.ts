/**
 * Due date (`target_date`) with time.
 *
 * The column has always been `DateTime` and the SLA (@utils/sla) has always computed a
 * precise instant — `base + label hours + priority adjustment`. What
 * threw the time away was the serialization (`dateOnly`) and the input, which read
 * "2026-09-30" as midnight UTC. Demands with a due time of a few hours were
 * impossible to represent.
 *
 * Format rules:
 *
 * 1. On OUTPUT, `target_date` is full ISO — `2026-09-30T21:00:00.000Z`.
 * 2. On INPUT three forms are valid, so as not to break integrations or old
 *    links:
 *      - ISO with timezone — `2026-09-30T14:00:00-04:00`, `...Z`  → literal instant
 *      - ISO without timezone — `2026-09-30T14:00`                 → 14:00 in the office timezone
 *      - plain date    — `2026-09-30`                         → END of day 30
 * 3. A plain date becomes the END of the day, not the start. A due date "09/30" that expired at
 *    00:00 of day 30 would be born expired: whoever wrote "09/30" is counting on
 *    the whole of day 30. It is also what is agreed in Portuguese — "hand it to me by
 *    the 30th" includes the 30th.
 * 4. "Day" is counted in the OFFICE TIMEZONE, not the process's. The API
 *    container runs in UTC and the users are in Mato Grosso do Sul (UTC-4); by
 *    the process clock, "end of day 30" would show on screen as 19:59 of day
 *    30 and the due date would expire four hours before agreed.
 *
 * `start_date` still comes out as a plain date (it is a start date, not an
 * instant), but enters through here with the opposite edge — start of day — so that
 * the stored instant falls on the same day it is displayed.
 */

/**
 * Timezone in which the day is counted. Mirrors the workspace `timezone`
 * (`America/Campo_Grande` in production); the env exists for whoever hosts the
 * instance in another state.
 */
export const FUSO = process.env.APP_TIMEZONE ?? "America/Campo_Grande";

/** `2026-09-30` — plain date, no time at all. */
const SO_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2026-09-30T14:00`, `2026-09-30 14:00:00.500` — has time, no timezone. */
const SEM_FUSO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/;

const RELOGIO = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSO,
  hour12: false,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

type Parede = { ano: number; mes: number; dia: number; hora: number; minuto: number; segundo: number };

/** What the office wall clock reads at a given instant. */
function parede(instante: Date): Parede {
  const partes: Record<string, string> = {};
  for (const p of RELOGIO.formatToParts(instante)) if (p.type !== "literal") partes[p.type] = p.value;
  return {
    ano: Number(partes.year),
    mes: Number(partes.month),
    dia: Number(partes.day),
    // Midnight comes out as "24" in some implementations of `hour12: false`.
    hora: Number(partes.hour) % 24,
    minuto: Number(partes.minute),
    segundo: Number(partes.second),
  };
}

/** How far ahead of UTC the timezone is at that instant, in milliseconds. */
function deslocamento(instante: Date): number {
  const p = parede(instante);
  const comoSeFosseUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  // The formatter does not return milliseconds, so it compares second by second.
  return comoSeFosseUtc - Math.floor(instante.getTime() / 1000) * 1000;
}

/**
 * The instant at which the office clock reads the requested time.
 *
 * Two passes: the first estimates the offset from the UTC guess, the
 * second confirms it already near the right instant — which matters if some day
 * the timezone goes back to having daylight saving time.
 */
function instanteLocal(
  ano: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number,
  segundo: number,
  ms: number
): Date {
  const comoUtc = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo, ms);
  const palpite = comoUtc - deslocamento(new Date(comoUtc));
  return new Date(comoUtc - deslocamento(new Date(palpite)));
}

/** First millisecond of the day, in the office timezone. */
export function inicioDoDia(ano: number, mes: number, dia: number): Date {
  return instanteLocal(ano, mes, dia, 0, 0, 0, 0);
}

/** Last millisecond of the day, in the office timezone. */
export function fimDoDia(ano: number, mes: number, dia: number): Date {
  return instanteLocal(ano, mes, dia, 23, 59, 59, 999);
}

/** Midnight today — or `dias` days ahead/behind — in the office timezone. */
export function inicioDeHoje(dias = 0, agora: Date = new Date()): Date {
  const p = parede(agora);
  return inicioDoDia(p.ano, p.mes, p.dia + dias);
}

/** `YYYY-MM-DD` of the day the instant falls on for someone at the office. */
export function dataLocal(instante: Date): string {
  const p = parede(instante);
  return `${p.ano}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** Which edge of the day a plain date occupies. */
export type BordaDoDia = "inicio" | "fim";

const BORDAS: Record<BordaDoDia, (ano: number, mes: number, dia: number) => Date> = {
  inicio: inicioDoDia,
  fim: fimDoDia,
};

/**
 * Interprets the received value as an instant, according to the three accepted forms.
 * `borda` only decides what to do with a plain date. Garbage becomes `null` instead of
 * `Invalid Date`, so as not to bring down the route or store a broken date.
 */
export function instanteDaEntrada(valor: unknown, borda: BordaDoDia): Date | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (typeof valor !== "string") return null;
  const texto = valor.trim();
  if (!texto) return null;

  const pura = SO_DATA.exec(texto);
  if (pura) return BORDAS[borda](Number(pura[1]), Number(pura[2]), Number(pura[3]));

  const local = SEM_FUSO.exec(texto);
  if (local) {
    return instanteLocal(
      Number(local[1]),
      Number(local[2]),
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6] ?? 0),
      Number((local[7] ?? "0").padEnd(3, "0"))
    );
  }

  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

/** Due date coming from the request body. Plain date = end of day. */
export function vencimentoRecebido(valor: unknown): Date | null {
  return instanteDaEntrada(valor, "fim");
}

/** Start coming from the request body. Plain date = start of day. */
export function inicioRecebido(valor: unknown): Date | null {
  return instanteDaEntrada(valor, "inicio");
}
