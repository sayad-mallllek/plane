/**
 * Field of the activity trail → the sentence the screen knows how to tell.
 *
 * Pure on purpose: the sentence map lives in `activity.tsx` (JSX), and testing the
 * rule would require loading half an interface. Only the decision lives here.
 */

/** Fields the trail records under another name but that tell the same story. */
const CAMPO_EQUIVALENTE: Record<string, string> = {
  // The API records the estimate TYPE in the field name (`estimate_points`,
  // `estimate_categories`): without this translation the row came out with only the avatar.
  estimate_points: "estimate_point",
  estimate_categories: "estimate_point",
};

/** A row without a field is the creation of the ticket — that is how the API records it. */
export function readActivityField(field: string | null | undefined): string {
  const campo = field || "issue";
  return CAMPO_EQUIVALENTE[campo] ?? campo;
}

/**
 * Does the screen have a sentence for this field? An internal marker and a new field do not, and the
 * row would come out with no text at all — only the avatar and the time.
 */
export function hasFraseDoCampo(field: string | null | undefined, camposNarrados: ReadonlySet<string>): boolean {
  return camposNarrados.has(readActivityField(field));
}
