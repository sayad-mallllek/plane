/**
 * The ticket priority (`Issue.priority`), in English.
 *
 * The database stores the key in English and whoever reads it shows the label: the reports, the
 * Analytics charts and the context that goes to the AI. Each of those places
 * had its own translation of the same column, and parallel translations of the same
 * thing end up diverging; the list lives here.
 */

/** The `Issue.priority` values, in the order the interface lists them. */
export const PRIORIDADES = ["urgent", "high", "medium", "low", "none"] as const;

export type Prioridade = (typeof PRIORIDADES)[number];

/**
 * The label as the modal picker shows it (it is the `packages/i18n` translation).
 * "None" is the name the absence has IN THE PICKER; in a chart
 * legend it reads better as "No priority", and that is why the reports
 * override only that item.
 */
export const ROTULO_DE_PRIORIDADE: Record<Prioridade, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "None",
};

const ROTULO_PT: Record<Prioridade, string> = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Média",
  low: "Baixa",
  none: "Nenhum",
};

function semAcento(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/** The database key and the already-translated label lead to the same place. */
const POR_TEXTO = new Map<string, string>(
  PRIORIDADES.flatMap((chave): [string, string][] => [
    [chave, ROTULO_DE_PRIORIDADE[chave]],
    [semAcento(ROTULO_DE_PRIORIDADE[chave]), ROTULO_DE_PRIORIDADE[chave]],
    // pt-BR screens still send the Portuguese label.
    [semAcento(ROTULO_PT[chave]), ROTULO_DE_PRIORIDADE[chave]],
  ]),
);

/**
 * The label of a priority, or `null` when the value is not one of them.
 *
 * Accepts both spellings because the value may come from the database (`"urgent"`)
 * or from a screen that already translated it (`"Urgent"`). Loose text does not become
 * a priority: whatever is not in the list comes out as absent.
 */
export function rotuloDePrioridade(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  return POR_TEXTO.get(semAcento(valor)) ?? null;
}

/**
 * Does the request CHANGE the stored priority? Only a change requires `issue.priority`: the
 * form resends all fields, and resending the same value is not a change.
 */
export function isPriorityChange(atual: string | null | undefined, recebida: unknown): boolean {
  if (recebida === undefined) return false;
  return recebida !== (atual ?? "none");
}
