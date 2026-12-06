/**
 * Pure rules for the import from the legacy system into the wiki (`scripts/import-wiki-legado.ts`):
 *  - the intranet "virtual disk" becomes the "Processos" page, an attachment block
 *    (`<attachment-component>`, the same as the editor's) per file;
 *  - the service desk FAQ becomes one page per category, with the subcategories in sections.
 * The script only reads the sources and writes; the HTML comes from here.
 */

export type ArquivoDoDisco = {
  titulo: string;
  assetId: string;
  nome: string;
  tamanho: number;
  mimeType: string;
};

export type PerguntaDoFaq = {
  pergunta: string;
  resposta: string;
  sistema: string | null;
  tags: string | null;
};

export type SubcategoriaDoFaq = {
  nome: string;
  perguntas: PerguntaDoFaq[];
};

const ENTIDADES_HTML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export const escapeHtml = (texto: string) => texto.replace(/[&<>"]/g, (c) => ENTIDADES_HTML[c]);

/**
 * Comparison key of a file name: without folder, extension, accent,
 * case and separators. The virtual disk stored "Diagrama_de_Atividade___..." for
 * the file that is now called "Diagrama de Atividade - ...".
 */
export function normalizeNomeDeArquivo(caminho: string): string {
  const base = caminho.split("/").pop() ?? caminho;
  return base
    .replace(/\.[^.]+$/, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Readable file name: "fluxo_trabalho_mensal.jpg" becomes "Fluxo trabalho mensal". */
const humanizeNomeDeArquivo = (arquivo: string) => {
  const semExtensao = arquivo
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return semExtensao.charAt(0).toUpperCase() + semExtensao.slice(1);
};

/** File title: the name registered on the virtual disk, or the readable file name. */
export function findTituloDoArquivo(catalogo: ReadonlyMap<string, string>, arquivo: string): string {
  return catalogo.get(normalizeNomeDeArquivo(arquivo)) ?? humanizeNomeDeArquivo(arquivo);
}

const buildAnexoHtml = (arquivo: ArquivoDoDisco) =>
  `<attachment-component src="${escapeHtml(arquivo.assetId)}" name="${escapeHtml(arquivo.nome)}" ` +
  `size="${arquivo.tamanho}" mimetype="${escapeHtml(arquivo.mimeType)}"></attachment-component>`;

/** "Processos" page: a heading and the attachment of each file, in alphabetical order. */
export function buildProcessosHtml(arquivos: ArquivoDoDisco[]): string {
  const introducao = "<p>Processes and technical rules brought over from the intranet virtual disk.</p>";
  const blocos = arquivos
    .toSorted((a, b) => a.titulo.localeCompare(b.titulo, "en-US"))
    .map((arquivo) => `<h3>${escapeHtml(arquivo.titulo)}</h3>${buildAnexoHtml(arquivo)}`);
  return introducao + blocos.join("");
}

const TEM_TAG_HTML = /<[a-z][^>]*>/i;
const BLOCOS_PERIGOSOS = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi;
const ATRIBUTOS_DE_EVENTO = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;

/**
 * FAQ answer as HTML. The service desk stored either plain text or HTML from its
 * editor: the text becomes paragraphs (a blank line separates paragraphs); the HTML is
 * kept, without `<script>`, `<style>` and event attributes.
 */
export function buildRespostaHtml(resposta: string): string {
  if (TEM_TAG_HTML.test(resposta)) return resposta.replace(BLOCOS_PERIGOSOS, "").replace(ATRIBUTOS_DE_EVENTO, "");
  return resposta
    .split(/\n\s*\n/)
    .map((paragrafo) => paragrafo.trim())
    .filter(Boolean)
    .map((paragrafo) => `<p>${escapeHtml(paragrafo).replace(/\r?\n/g, "<br>")}</p>`)
    .join("");
}

const buildPerguntaHtml = (item: PerguntaDoFaq) =>
  [
    `<h3>${escapeHtml(item.pergunta)}</h3>`,
    buildRespostaHtml(item.resposta),
    item.sistema ? `<p>System: ${escapeHtml(item.sistema)}</p>` : "",
    item.tags?.trim() ? `<p>Keywords: ${escapeHtml(item.tags.trim())}</p>` : "",
  ].join("");

/** Page of a FAQ category: each subcategory is a section with its questions. */
export function buildFaqCategoriaHtml(subcategorias: SubcategoriaDoFaq[]): string {
  return subcategorias
    .filter((sub) => sub.perguntas.length > 0)
    .map((sub) => `<h2>${escapeHtml(sub.nome)}</h2>${sub.perguntas.map(buildPerguntaHtml).join("")}`)
    .join("");
}

/** Plain text for `description_stripped` (the wiki search reads this column). */
export const stripHtml = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
