import { sanitizeHTML } from "@plane/utils";

/**
 * The editor text as the AI needs to receive it: one line per block.
 *
 * `sanitizeHTML` removes the tags and puts nothing in their place, so
 * `<p>ofício</p><p>Situação atual</p>` arrives on the other side as
 * `"ofícioSituação atual"` — a single word. The AI checklist looks for
 * concepts by word boundary, and there is no boundary left: measured
 * on the Sanções ticket, the score fell from 86 to 56 and the screen charged the author
 * "Falta a situação atual" on a text whose second line is "Situação atual".
 * The five criteria in DADO/QUANDO/ENTÃO (Gherkin) became a single line for the same
 * reason.
 *
 * The break goes where the block ended — paragraph, list item, heading,
 * table row, `<br>` — before the tags are removed. Nothing in the
 * author's text is altered: only the break the HTML already said existed is added.
 */
const FIM_DE_BLOCO = /<\/(p|div|li|h[1-6]|tr|blockquote|pre)>|<br\s*\/?>/gi;

export const textoDoEditor = (html: string | null | undefined): string =>
  sanitizeHTML((html ?? "").replace(FIM_DE_BLOCO, "$&\n"))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
