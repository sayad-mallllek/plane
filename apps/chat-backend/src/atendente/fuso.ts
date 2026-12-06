/**
 * Day in the company time zone. The container runs in UTC; business hours, holidays and
 * period filters are registered in local time. Pure.
 */

/** The day (YYYY-MM-DD) of an instant in the given time zone. */
export const readDataLocal = (instante: Date, fuso: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    instante
  );

/** Instant at which the local day `data` (YYYY-MM-DD) starts in the given time zone. */
export function readInicioDoDia(data: string, fuso: string): Date {
  const meiaNoiteUtc = new Date(`${data}T00:00:00Z`);
  // Difference between the UTC clock and the time zone's at that instant (same reading on both sides).
  const deslocamento =
    new Date(meiaNoiteUtc.toLocaleString("en-US", { timeZone: "UTC" })).getTime() -
    new Date(meiaNoiteUtc.toLocaleString("en-US", { timeZone: fuso })).getTime();
  return new Date(meiaNoiteUtc.getTime() + deslocamento);
}
