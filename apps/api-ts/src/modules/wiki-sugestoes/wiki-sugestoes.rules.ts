/**
 * Pure rules for the Quality wiki suggestions when opening a request: the free
 * text of the problem becomes a query for the Quality AI, each result becomes a
 * suggestion (wiki address, system, excerpt), the pages of the chosen system
 * move up, and the AI answer is read and trimmed to the size of a notice.
 * No database, no network.
 */

/** Terms that go into the query. Service text is long; the beginning gives the subject. */
export const LIMITE_DE_TERMOS_DA_WIKI = 8;

/** Pages returned, and also the cap on those sent to the AI as reference. */
export const LIMITE_DE_PAGINAS_DA_WIKI = 5;

/** Cap on the suggestion shown in the modal: a short paragraph, not a manual. */
export const LIMITE_DA_SUGESTAO = 600;

/** Cap on each page's excerpt in the modal list. */
export const LIMITE_DO_TRECHO = 300;

/** Cap on the problem text sent to the AI; the body comes from the browser. */
export const LIMITE_DO_TEXTO_DO_PROBLEMA = 4000;

/** Words with fewer letters than this do not help find a page (de, o, a, 12). */
const TAMANHO_MINIMO_DO_TERMO = 3;

/**
 * Words that appear in almost every report and do not distinguish one page from
 * another. Written without accents: the comparison is made on text already stripped of accents.
 * Besides Portuguese stop words, the service filler phrases are included
 * ("o cliente não consegue…") and the operators a person might type.
 * Portuguese on purpose: it matches the Portuguese text customers write.
 */
const PALAVRAS_VAZIAS = new Set([
  "que",
  "para",
  "com",
  "nao",
  "uma",
  "umas",
  "uns",
  "por",
  "mais",
  "mas",
  "como",
  "foi",
  "ele",
  "ela",
  "eles",
  "elas",
  "isso",
  "isto",
  "esse",
  "essa",
  "esses",
  "essas",
  "este",
  "esta",
  "estes",
  "estas",
  "aquele",
  "aquela",
  "seu",
  "sua",
  "seus",
  "suas",
  "meu",
  "minha",
  "nos",
  "nas",
  "dos",
  "das",
  "aos",
  "pelo",
  "pela",
  "pelos",
  "pelas",
  "num",
  "numa",
  "sem",
  "sob",
  "sobre",
  "entre",
  "ate",
  "apos",
  "quando",
  "onde",
  "qual",
  "quais",
  "quem",
  "porque",
  "pois",
  "entao",
  "tambem",
  "ainda",
  "muito",
  "pouco",
  "todo",
  "toda",
  "todos",
  "todas",
  "cada",
  "outro",
  "outra",
  "mesmo",
  "mesma",
  "ter",
  "tem",
  "tinha",
  "teve",
  "ser",
  "sao",
  "era",
  "estar",
  "estao",
  "estava",
  "fica",
  "ficou",
  "fazer",
  "faz",
  "fez",
  "pode",
  "podem",
  "poder",
  "nem",
  "sim",
  "aqui",
  "ali",
  "lhe",
  "lhes",
  "voce",
  "voces",
  "nosso",
  "nossa",
  "dele",
  "dela",
  "deles",
  "delas",
  "depois",
  "antes",
  "agora",
  "hoje",
  "ontem",
  "consegue",
  "conseguem",
  "conseguindo",
  "consigo",
  "cliente",
  "clientes",
  "usuario",
  "usuaria",
  "favor",
  "bom",
  "boa",
  "dia",
  "tarde",
  "noite",
  "ola",
  "obrigado",
  "obrigada",
  "gostaria",
  "preciso",
  "precisa",
  "problema",
  "sistema",
  "and",
  "not",
]);

const withoutAcento = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "");

/** Comparison key: no accents, no case. */
const buildChaveDoTermo = (termo: string) => withoutAcento(termo.toLowerCase());

const isTermoUtil = (termo: string) =>
  termo.length >= TAMANHO_MINIMO_DO_TERMO && !PALAVRAS_VAZIAS.has(buildChaveDoTermo(termo));

/**
 * The terms of the text, lowercase and WITH accents, without repetition, in the order
 * they were written. The accent stays because the Quality wiki search
 * distinguishes it ("emissao" does not find "emissão"); repetition and stop words
 * are compared without it.
 */
export const extractTermosDaWiki = (texto: string): string[] => {
  const termos = texto
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(isTermoUtil);
  const chaves = termos.map(buildChaveDoTermo);
  return termos.filter((_, i) => chaves.indexOf(chaves[i]) === i).slice(0, LIMITE_DE_TERMOS_DA_WIKI);
};

/**
 * The query for `GET /api/wiki/search`: the terms joined by OR. The Quality
 * wiki search joins loose words with AND, and a three-sentence report would
 * find no page at all. The terms only have letters and digits, so nothing the
 * person typed becomes an operator.
 */
export const buildConsultaDaWiki = (texto: string): string => extractTermosDaWiki(texto).join(" or ");

// ── Search result ───────────────────────────────────────────────────────

/** A Quality wiki page, as the Quality AI search returns it. */
export type PaginaDaIaDaQuality = { id: string; title: string; path: string; tags: string[]; summary: string };

/** What the modal receives per page. */
export type SugestaoDaWiki = { id: string; name: string; trecho: string; url: string; sistema: string };

/** The system chosen in the modal, to prioritize its pages. */
export type SistemaDaBusca = { identifier: string; name: string };

const readTextoSolto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

const readId = (valor: unknown) => (typeof valor === "number" ? String(valor) : readTextoSolto(valor));

const readTags = (valor: unknown): string[] =>
  Array.isArray(valor) ? valor.filter((tag): tag is string => typeof tag === "string" && !!tag.trim()) : [];

const readPagina = (bruto: unknown): PaginaDaIaDaQuality => {
  const pagina = (bruto ?? {}) as Record<string, unknown>;
  return {
    id: readId(pagina.id),
    title: readTextoSolto(pagina.title),
    path: readTextoSolto(pagina.path),
    tags: readTags(pagina.tags),
    summary: readTextoSolto(pagina.summary),
  };
};

const isPaginaCompleta = (pagina: PaginaDaIaDaQuality) => !!(pagina.id && pagina.title && pagina.path);

/** The body of `/api/wiki/search`, checked: whatever is not a page becomes nothing. */
export const readPaginasDaBusca = (corpo: unknown): PaginaDaIaDaQuality[] => {
  const resultados = (corpo as { results?: unknown } | null)?.results;
  if (!Array.isArray(resultados)) return [];
  return resultados.map(readPagina).filter(isPaginaCompleta);
};

const withoutBarrasNasPontas = (path: string) => path.replace(/^\/+|\/+$/g, "");

/** Public address of the page in the Quality wiki. */
export const buildUrlDaWiki = (urlDaWiki: string, path: string): string =>
  `${urlDaWiki}/${withoutBarrasNasPontas(path).split("/").map(encodeURIComponent).join("/")}`;

/**
 * Address of the document in the Quality report: that is where Service reads the
 * page (request from 11/16/2026). The report opens any wiki document
 * by id, not by path.
 */
export const buildUrlDoInforme = (urlDoInforme: string, id: string): string =>
  `${urlDoInforme}/document/${encodeURIComponent(id)}`;

/** The body of `/api/wiki/documents`: the id of each path, to find in the report the page cited by the AI. */
export const readIdsPorCaminho = (corpo: unknown): Map<string, string> => {
  const documentos = (corpo as { documents?: unknown } | null)?.documents;
  if (!Array.isArray(documentos)) return new Map();
  const paginas = documentos.map(readPagina).filter((pagina) => pagina.id && pagina.path);
  return new Map(paginas.map((pagina) => [withoutBarrasNasPontas(pagina.path), pagina.id]));
};

export type EnderecosDaWiki = { urlDoInforme: string; urlDaWiki: string };

/**
 * The address of a page cited only by path (the AI does not return the id): in the
 * report when the id is known; otherwise in the wiki, so the link does not break.
 */
export const buildReadUrlDaPagina =
  (enderecos: EnderecosDaWiki, idsPorCaminho: Map<string, string>) =>
  (path: string): string => {
    const id = idsPorCaminho.get(withoutBarrasNasPontas(path));
    return id ? buildUrlDoInforme(enderecos.urlDoInforme, id) : buildUrlDaWiki(enderecos.urlDaWiki, path);
  };

/** The path starts with the system: `siart/...`, `Planejar/...`, `web/...`. */
export const readSistemaDoPath = (path: string): string => withoutBarrasNasPontas(path).split("/")[0];

/** Comparable label: no accents, no case, underscore and hyphen as space. */
const normalizeRotulo = (texto: string) =>
  buildChaveDoTermo(texto)
    .replace(/[\s_-]+/g, " ")
    .trim();

/**
 * The page belongs to the system when a piece of the path (`siart/...`,
 * `web/SIART/...`), or one of the tags, is its identifier or name.
 * Whole piece: `siartweb` is not `siart`.
 */
export const isPaginaDoSistema = (path: string, tags: string[], sistema: SistemaDaBusca): boolean => {
  const nomesDoSistema = new Set([sistema.identifier, sistema.name].map(normalizeRotulo).filter(Boolean));
  return [...path.split("/"), ...tags].map(normalizeRotulo).some((rotulo) => nomesDoSistema.has(rotulo));
};

/** Pages of the chosen system first; within each group, the search order. */
export const prioritizePaginasDoSistema = (
  paginas: PaginaDaIaDaQuality[],
  sistema: SistemaDaBusca | null
): PaginaDaIaDaQuality[] => {
  if (!sistema) return paginas;
  const isDoSistema = (pagina: PaginaDaIaDaQuality) => isPaginaDoSistema(pagina.path, pagina.tags, sistema);
  return [...paginas.filter(isDoSistema), ...paginas.filter((pagina) => !isDoSistema(pagina))];
};

/** Cuts at the end of a word, with an ellipsis. */
const limitTexto = (texto: string, limite: number): string => {
  const limpo = texto.trim();
  if (limpo.length <= limite) return limpo;
  const recorte = limpo.slice(0, limite - 1);
  const fimDaPalavra = recorte.lastIndexOf(" ");
  return `${(fimDaPalavra > 0 ? recorte.slice(0, fimDaPalavra) : recorte).trimEnd()}…`;
};

const ENTIDADES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

/**
 * The beginning of the page text, as plain text: without headings (the first
 * repeats the page name), without markup and without entities.
 */
export const buildTrechoDoConteudo = (html: string): string =>
  limitTexto(
    html
      .replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;/g, (entidade) => ENTIDADES[entidade])
      .replace(/\s+/g, " "),
    LIMITE_DO_TRECHO
  );

/**
 * A page as the modal shows it. The excerpt is the search summary; without it, the
 * beginning of the content; without content, the tags.
 */
export const mapSugestaoDaWiki = (
  pagina: PaginaDaIaDaQuality,
  urlDoInforme: string,
  conteudo = ""
): SugestaoDaWiki => ({
  id: pagina.id,
  name: pagina.title,
  trecho: limitTexto(pagina.summary, LIMITE_DO_TRECHO) || buildTrechoDoConteudo(conteudo) || pagina.tags.join(", "),
  url: buildUrlDoInforme(urlDoInforme, pagina.id),
  sistema: readSistemaDoPath(pagina.path),
});

// ── Suggested solution ──────────────────────────────────────────────────────

/** Trims the AI reply to the size of the modal notice. */
export const limitSugestao = (texto: string): string => limitTexto(texto, LIMITE_DA_SUGESTAO);

export type PedidoDeResolucao = { texto: string; paginaIds: string[] };

/** Quality wiki page id: a number. Nothing that changes the call path. */
const isIdDaWiki = (id: string) => /^\d{1,12}$/.test(id);

const readPaginaIds = (valor: unknown): string[] => {
  if (!Array.isArray(valor)) return [];
  return [...new Set(valor.map(readId).filter(isIdDaWiki))].slice(0, LIMITE_DE_PAGINAS_DA_WIKI);
};

/** The body of `POST .../wiki/sugestoes/resolver/`, checked field by field. */
export const readPedidoDeResolucao = (corpo: unknown): PedidoDeResolucao => {
  const bruto = (corpo ?? {}) as { texto?: unknown; paginas?: unknown };
  return {
    texto: readTextoSolto(bruto.texto).slice(0, LIMITE_DO_TEXTO_DO_PROBLEMA),
    paginaIds: readPaginaIds(bruto.paginas),
  };
};

/**
 * The question for `POST /api/ai/query`. The Quality AI searches the knowledge
 * base on its own; the titles of the pages the modal already found help that
 * search land on the same subject.
 */
export const buildPerguntaDeResolucao = (texto: string, titulos: string[]): string =>
  [
    "I am on the support service team and the customer reported the problem below.",
    "What should I do to resolve it? Answer in English, in a few sentences, with the step-by-step from the wiki.",
    "",
    `Problem: ${texto}`,
    ...(titulos.length ? ["", `Wiki pages that may help: ${titulos.join("; ")}.`] : []),
  ].join("\n");

export type PaginaConsultada = { name: string; url: string };

export type RespostaDaIa = { sugestao: string; paginas_consultadas: PaginaConsultada[] };

/** The pages the AI used, without repeats (it returns one item per excerpt found). */
const readPaginasConsultadas = (valor: unknown, readUrl: (path: string) => string): PaginaConsultada[] => {
  const paginas = Array.isArray(valor) ? valor.map(readPagina) : [];
  const unicas = new Map(paginas.filter((p) => p.title && p.path).map((p) => [p.path, p]));
  return [...unicas.values()].map((p) => ({ name: p.title, url: readUrl(p.path) }));
};

/**
 * The response of `/api/ai/query`, or `null` when there is nothing to show. The
 * service returns its own error with status 200 (`source_info.source = "Error"`
 * and an apology in `response`): that is not a suggestion.
 */
export const readRespostaDaIa = (corpo: unknown, readUrl: (path: string) => string): RespostaDaIa | null => {
  const bruto = (corpo ?? {}) as { response?: unknown; source_info?: { source?: unknown; pages_consulted?: unknown } };
  const sugestao = limitSugestao(readTextoSolto(bruto.response));
  if (!sugestao || bruto.source_info?.source === "Error") return null;
  return { sugestao, paginas_consultadas: readPaginasConsultadas(bruto.source_info?.pages_consulted, readUrl) };
};

/**
 * Why there was no suggestion. Screen text: the person reads it and carries on with the
 * pages already in the modal.
 */
export const MOTIVO_DA_SUGESTAO = {
  semTexto: "Describe the problem to get a suggestion.",
  semIa: "The Quality AI did not respond right now.",
} as const;
