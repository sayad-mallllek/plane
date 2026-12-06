/**
 * Pure rules for the internal report: validation and the record day.
 *
 * The report keeps only the DAY, in the company time zone. Hours and minutes would allow
 * cross-referencing with the access log, with the schedule of who was in the room or with the
 * audit trail itself, and identifying the author of the anonymous report.
 */
import type { FieldErrorItem } from "@utils/field-error";

export const TITULO_MAXIMO = 200;
const DESCRICAO_MAXIMA = 10_000;

export type DenunciaData = { title: string; description: string; isAnonymous: boolean };

const text = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/** `YYYY-MM-DD` of the instant in the given time zone. */
export function formatDiaLocal(instante: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    instante
  );
}

type Check = [path: string, messageOf: (body: Record<string, unknown>) => string | null];

const CHECKS: Check[] = [
  [
    "title",
    (b) => {
      if (!text(b.title)) return "Enter the title.";
      if (text(b.title).length > TITULO_MAXIMO) return `The title can be at most ${TITULO_MAXIMO} characters.`;
      return null;
    },
  ],
  ["description", (b) => (text(b.description) ? null : "Describe what happened.")],
];

export function validateDenunciaInput(body: Record<string, unknown>): { data: DenunciaData; errors: FieldErrorItem[] } {
  const errors = CHECKS.map(([path, messageOf]) => ({ path, message: messageOf(body) })).filter(
    (e): e is FieldErrorItem => e.message !== null
  );
  return {
    errors,
    data: {
      title: text(body.title),
      description: text(body.description).slice(0, DESCRICAO_MAXIMA),
      isAnonymous: body.is_anonymous === true,
    },
  };
}
