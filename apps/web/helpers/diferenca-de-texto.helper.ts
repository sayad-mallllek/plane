/**
 * The difference between the author's text and the AI proposal, word by word.
 *
 * Serves the side-by-side comparison of "Improve with AI" (Part 3 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`): the writer needs to **see** what goes out
 * and what comes in before deciding, and there is no informed decision looking at two
 * blocks of running text.
 *
 * Three choices live here:
 *
 * 1. **Compares readable text, not markup.** The content is editor HTML;
 *    diffing `<p>` against `<div>` would fill the screen with noise nobody
 *    cares about. Tags become line breaks and disappear.
 * 2. **The unit is the word.** Character by character paints half of each
 *    word and is tiring to read; line by line hides the swap of a single word in the
 *    middle of a paragraph, which is exactly what the AI tends to do.
 * 3. **No library.** An LCS with prefix and suffix trimming handles ticket text
 *    with room to spare, and the monorepo has no diff library — it is not
 *    worth a new dependency.
 */

/** `saiu` only exists in the author's text; `entrou` only in the AI proposal. */
export type TTipoDeTrecho = "igual" | "saiu" | "entrou";

export type TTrechoDeDiferenca = {
  tipo: TTipoDeTrecho;
  texto: string;
};

/**
 * Above this the LCS table goes past a few million cells and the computation costs
 * more than the information is worth. A ticket description rarely gets close;
 * when it does, the differing stretch becomes a single block — still readable.
 */
const LIMITE_DE_PALAVRAS = 1200;

/** A block close and `<br>` count as one line break; the rest disappears. */
const FIM_DE_BLOCO = /<\/(?:p|div|li|h[1-6]|blockquote|pre|tr|figcaption)>|<br\s*\/?>/gi;

const ENTIDADES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

const ENTIDADE = /&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;|&apos;/gi;

/** Editor HTML as the text a person would read aloud. */
export const textoLegivel = (html: string): string =>
  html
    .replace(FIM_DE_BLOCO, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(ENTIDADE, (entidade) => ENTIDADES[entidade.toLowerCase()] ?? entidade)
    .split("\n")
    .map((linha) => linha.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Each word is a token; so is each line break, so it is not lost. */
const emTokens = (texto: string): string[] => texto.match(/\n|\S+/g) ?? [];

type TCorrida = {
  tipo: TTipoDeTrecho;
  tokens: string[];
};

/** Joins the run back into text: space between words, nothing around the line break. */
const juntar = (tokens: string[]): string =>
  tokens.reduce((texto, token) => {
    if (texto === "") return token;
    if (token === "\n" || texto.endsWith("\n")) return texto + token;
    return `${texto} ${token}`;
  }, "");

const acrescentar = (corridas: TCorrida[], tipo: TTipoDeTrecho, tokens: string[]): TCorrida[] => {
  if (tokens.length === 0) return corridas;
  const ultima = corridas[corridas.length - 1];
  // `push(...tokens)` overflows the stack on very long text; the loop does not.
  if (ultima?.tipo === tipo) {
    tokens.forEach((token) => ultima.tokens.push(token));
    return corridas;
  }
  corridas.push({ tipo, tokens: tokens.slice() });
  return corridas;
};

/** How many leading tokens the two lists have in common. */
const prefixoComum = (antes: string[], depois: string[]): number => {
  const teto = Math.min(antes.length, depois.length);
  let total = 0;
  while (total < teto && antes[total] === depois[total]) total += 1;
  return total;
};

/** Same from the end, without overrunning the prefix already counted. */
const sufixoComum = (antes: string[], depois: string[], prefixo: number): number => {
  const teto = Math.min(antes.length, depois.length) - prefixo;
  let total = 0;
  while (total < teto && antes[antes.length - 1 - total] === depois[depois.length - 1 - total]) total += 1;
  return total;
};

/**
 * The differing middle, solved by the longest common subsequence.
 *
 * The table is filled from back to front so that the walk back is a
 * walk of increasing `i`/`j` — so the reading order comes out
 * ready-made, with no list reversal at the end.
 */
const compararMiolo = (antes: string[], depois: string[]): TCorrida[] => {
  const n = antes.length;
  const m = depois.length;
  const largura = m + 1;
  const tabela = new Uint32Array((n + 1) * largura);

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      tabela[i * largura + j] =
        antes[i] === depois[j]
          ? tabela[(i + 1) * largura + j + 1] + 1
          : Math.max(tabela[(i + 1) * largura + j], tabela[i * largura + j + 1]);
    }
  }

  const corridas: TCorrida[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (antes[i] === depois[j]) {
      acrescentar(corridas, "igual", [antes[i]]);
      i += 1;
      j += 1;
      continue;
    }
    if (tabela[(i + 1) * largura + j] >= tabela[i * largura + j + 1]) {
      acrescentar(corridas, "saiu", [antes[i]]);
      i += 1;
      continue;
    }
    acrescentar(corridas, "entrou", [depois[j]]);
    j += 1;
  }
  acrescentar(corridas, "saiu", antes.slice(i));
  acrescentar(corridas, "entrou", depois.slice(j));
  return corridas;
};

/**
 * The space that separates two runs stays in the **previous** run, never in the
 * following one. Two reasons, in this order:
 *
 * - highlighting a removed word does not carry a painted space in front of it;
 * - each side stays readable after hiding what is not its own. If the space
 *   lived in the following stretch, filtering out the middle `entrou` would glue the neighboring
 *   words on the author's side together.
 *
 * That is why the space is added even when the following stretch starts with a line
 * break: that break may be exactly the one the other side lacks, and a space
 * left before a line end is invisible.
 */
const emTrechos = (corridas: TCorrida[]): TTrechoDeDiferenca[] => {
  const trechos: TTrechoDeDiferenca[] = [];
  corridas.forEach((corrida) => {
    const texto = juntar(corrida.tokens);
    if (texto === "") return;
    const anterior = trechos[trechos.length - 1];
    if (anterior && !anterior.texto.endsWith("\n")) anterior.texto += " ";
    trechos.push({ tipo: corrida.tipo, texto });
  });
  return trechos;
};

/** The comparison between two plain texts, in reading order. */
export const diferencaEmPalavras = (antes: string, depois: string): TTrechoDeDiferenca[] => {
  const tokensAntes = emTokens(antes);
  const tokensDepois = emTokens(depois);

  const prefixo = prefixoComum(tokensAntes, tokensDepois);
  const sufixo = sufixoComum(tokensAntes, tokensDepois, prefixo);
  const mioloAntes = tokensAntes.slice(prefixo, tokensAntes.length - sufixo);
  const mioloDepois = tokensDepois.slice(prefixo, tokensDepois.length - sufixo);

  const grandeDemais = mioloAntes.length > LIMITE_DE_PALAVRAS || mioloDepois.length > LIMITE_DE_PALAVRAS;
  const meio = grandeDemais
    ? acrescentar(acrescentar([], "saiu", mioloAntes), "entrou", mioloDepois)
    : compararMiolo(mioloAntes, mioloDepois);

  const corridas = acrescentar([], "igual", tokensAntes.slice(0, prefixo));
  meio.forEach((corrida) => acrescentar(corridas, corrida.tipo, corrida.tokens));
  acrescentar(corridas, "igual", tokensAntes.slice(tokensAntes.length - sufixo));

  return emTrechos(corridas);
};

/** The same comparison starting from the HTML the editor stores. */
export const diferencaEntreHtml = (antesHtml: string, depoisHtml: string): TTrechoDeDiferenca[] =>
  diferencaEmPalavras(textoLegivel(antesHtml), textoLegivel(depoisHtml));

/** `false` when the AI only touched the markup: the words are the same. */
export const temDiferenca = (trechos: TTrechoDeDiferenca[]): boolean =>
  trechos.some((trecho) => trecho.tipo !== "igual");
