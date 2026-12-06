/**
 * Rules for the "In the wiki" block of the request modal, without React: the text that
 * goes into the search, when searching is worthwhile and what to show from the AI answer. The
 * search itself runs against the Quality wiki, on the server:
 * `GET /workspaces/:slug/wiki/sugestoes/`.
 */

/** Wait after the last keystroke before searching. */
export const ATRASO_DA_BUSCA_NA_WIKI_MS = 600;

/** With fewer words than this, the report does not yet say what it is about. */
export const MINIMO_DE_PALAVRAS_DA_WIKI = 3;

/** A Quality wiki page: `url` is its public address, `sistema` the first path segment. */
export type TSugestaoDaWiki = {
  id: string;
  name: string;
  trecho: string;
  url: string;
  sistema: string;
};

export type TPaginaConsultada = { name: string; url: string };

export type TSugestaoDeSolucao =
  | { sugestao: string; paginas_consultadas: TPaginaConsultada[] }
  | { sugestao: null; motivo: string };

/** No answer from the Quality AI (down, network error). */
export const MENSAGEM_SEM_IA = "The Quality AI did not respond just now.";

const ENTIDADES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

const withoutEspacoRepetido = (texto: string) => texto.replace(/\s+/g, " ").trim();

/** The rich editor text, without markup: each block becomes a separate word. */
export const extractTextoDoHtml = (html: string): string =>
  withoutEspacoRepetido(
    html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;/g, (entidade) => ENTIDADES[entidade])
  );

/** What goes into the search: the title and the details, as plain text. */
export const buildTextoDaBuscaNaWiki = (titulo: string, complementoHtml: string): string =>
  withoutEspacoRepetido(`${titulo} ${extractTextoDoHtml(complementoHtml)}`);

/** Search when the report already has enough words to state the subject. */
export const isHoraDeBuscarNaWiki = (texto: string): boolean =>
  (texto.match(/[\p{L}\p{N}]+/gu) ?? []).length >= MINIMO_DE_PALAVRAS_DA_WIKI;

/** The AI suggestion, the reason there is none, or the notice that it did not respond. */
export const readMensagemDaSugestao = (resposta: TSugestaoDeSolucao | undefined): string =>
  resposta?.sugestao ?? (resposta && "motivo" in resposta ? resposta.motivo : MENSAGEM_SEM_IA);

/** The wiki pages the AI used to answer. */
export const readFontesDaSugestao = (resposta: TSugestaoDeSolucao | undefined): TPaginaConsultada[] =>
  resposta && "paginas_consultadas" in resposta ? resposta.paginas_consultadas : [];
