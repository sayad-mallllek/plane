/**
 * Sizes of a widget on the home page grid, as a fraction of the width. Single
 * source: applies to the person's preferences and to the `defaultSize` that the
 * manifest of an installed widget declares.
 */
export const TAMANHOS_DE_WIDGET = ["1/3", "1/2", "2/3", "1/1"] as const;
export type TamanhoDeWidget = (typeof TAMANHOS_DE_WIDGET)[number];

export const isTamanhoDeWidget = (valor: unknown): valor is TamanhoDeWidget =>
  TAMANHOS_DE_WIDGET.includes(valor as TamanhoDeWidget);
