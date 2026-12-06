/**
 * The rich text written in the portal, cleaned before it becomes a ticket.
 *
 * The portal editor is a simple `contenteditable`, and what it sends is raw
 * HTML coming from a browser that is not ours: the customer pastes from Word, from email,
 * from another system, and in the worst case writes it by hand. **No security
 * decision can be left on the customer's side**, so everything that arrives goes through
 * here, against an allow list: what is not on it does not get in.
 *
 * Two ideas hold the file up:
 *
 *  1. **Allow list, never a block list.** We do not try to guess what is
 *     dangerous; we know what is acceptable (paragraph, bold, list, link) and
 *     discard the rest. No attribute survives, except the `href` of a link
 *     with a known scheme.
 *  2. **The output is product HTML.** The team opens this text in the Plane
 *     editor, so `div` becomes a paragraph, `b` becomes `strong`, and what is left
 *     is always a block: it is the format the rest of the system already stores.
 *
 * Media (image, video) is left out of the text on purpose: in the portal it is an attachment
 * of the ticket, which is where the team already looks for files (see `anexos.ts`).
 */

const LIMITES = {
  /** Cap on what we accept to analyze: above it is an attack or an accidental paste. */
  entrada: 120_000,
  /** Cap on the stored text, counting only visible characters. */
  texto: 20_000,
} as const;

/** What stays, already under the name the product editor understands. */
const TAGS_PERMITIDAS: ReadonlyMap<string, string> = new Map([
  ["p", "p"],
  ["div", "p"],
  // A customer heading is almost always disguised emphasis; it becomes a paragraph.
  ["h1", "p"],
  ["h2", "p"],
  ["h3", "p"],
  ["h4", "p"],
  ["h5", "p"],
  ["h6", "p"],
  ["br", "br"],
  ["strong", "strong"],
  ["b", "strong"],
  ["em", "em"],
  ["i", "em"],
  ["u", "u"],
  ["s", "s"],
  ["strike", "s"],
  ["del", "s"],
  ["ul", "ul"],
  ["ol", "ol"],
  ["li", "li"],
  ["blockquote", "blockquote"],
  ["code", "code"],
  ["pre", "pre"],
  ["a", "a"],
]);

/** Here the content disappears along with the tag: what is inside is not customer text. */
const CONTEUDO_DESCARTADO = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "math",
  "iframe",
  "object",
  "embed",
  "head",
  "title",
  "audio",
  "video",
]);

/** Blocks: the presence of one of them says the output is already in the product format. */
const TEM_BLOCO = /<(p|ul|ol|blockquote|pre)[ >]/;

const ESQUEMA_ACEITO = /^(https?:\/\/|mailto:)/i;

/** An `&` that is already part of an entity stays; a loose one becomes `&amp;`. */
const E_COMERCIAL_SOLTO = /&(?![a-zA-Z][a-zA-Z0-9]{1,30};|#\d{1,7};|#[xX][0-9a-fA-F]{1,6};)/g;

type Marcacao =
  | { tipo: "texto"; valor: string }
  | { tipo: "abre"; nome: string; atributos: string; sozinha: boolean }
  | { tipo: "fecha"; nome: string };

/**
 * Where the tag ends, respecting quotes.
 *
 * Without this, `<a href="data:text/html,<script>">` would be cut at the `<` inside
 * the attribute and the rest would leak out as text, which is exactly the loophole used
 * to get past a naive sanitizer.
 */
function fimDaTag(entrada: string, inicio: number): number {
  let aspas = "";
  for (let i = inicio; i < entrada.length; i++) {
    const caractere = entrada[i]!;
    if (aspas) {
      if (caractere === aspas) aspas = "";
      continue;
    }
    if (caractere === '"' || caractere === "'") {
      aspas = caractere;
      continue;
    }
    if (caractere === ">") return i;
  }
  return -1;
}

/** Splits the HTML into markup and text, judging nothing: the consumer does the judging. */
function* percorrer(entrada: string): Generator<Marcacao> {
  let posicao = 0;
  while (posicao < entrada.length) {
    const abertura = entrada.indexOf("<", posicao);
    if (abertura < 0) {
      yield { tipo: "texto", valor: entrada.slice(posicao) };
      return;
    }
    if (abertura > posicao) yield { tipo: "texto", valor: entrada.slice(posicao, abertura) };

    if (entrada.startsWith("<!--", abertura)) {
      const fim = entrada.indexOf("-->", abertura);
      posicao = fim < 0 ? entrada.length : fim + 3;
      continue;
    }

    const fim = fimDaTag(entrada, abertura + 1);
    if (fim < 0) {
      // A loose `<` at the end of the text: it is text, not markup.
      yield { tipo: "texto", valor: entrada.slice(abertura) };
      return;
    }
    const cru = entrada.slice(abertura + 1, fim);
    posicao = fim + 1;

    // Doctype and processing instructions have no content of interest.
    if (cru.startsWith("!") || cru.startsWith("?")) continue;
    if (cru.startsWith("/")) {
      yield { tipo: "fecha", nome: cru.slice(1).trim().toLowerCase() };
      continue;
    }
    const nome = (cru.match(/^[a-zA-Z][a-zA-Z0-9:_-]*/)?.[0] ?? "").toLowerCase();
    if (!nome) continue;
    yield {
      tipo: "abre",
      nome,
      atributos: cru.slice(nome.length),
      sozinha: cru.trimEnd().endsWith("/"),
    };
  }
}

function escaparTexto(valor: string): string {
  return valor.replace(E_COMERCIAL_SOLTO, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escaparAtributo(valor: string): string {
  return valor.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The link `href`, or `null` when the scheme is not a browsable one. */
function enderecoDoLink(atributos: string): string | null {
  const achado = atributos.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
  const bruto = (achado?.[2] ?? achado?.[3] ?? achado?.[4] ?? "").trim();
  // A control character in the middle ("java\0script:") is the classic disguise; it is removed before checking.
  // oxlint-disable-next-line no-control-regex -- that is the point: control characters are removed.
  const endereco = bruto.replace(/[\u0000-\u0020\u007f]/g, "");
  if (!ESQUEMA_ACEITO.test(endereco)) return null;
  return escaparAtributo(endereco);
}

/**
 * The attributes the tag carries to the output.
 * `null` means "discard the tag and keep its text".
 */
function atributosDe(tag: string, atributos: string): string | null {
  if (tag !== "a") return "";
  const endereco = enderecoDoLink(atributos);
  if (!endereco) return null;
  // The link is third-party: it opens outside, without passing the origin page or credit.
  return ` href="${endereco}" target="_blank" rel="noopener noreferrer nofollow"`;
}

type Ignorando = { nome: string; profundidade: number };

/** While we ignore a block (script, style...), only its closing matters. */
function seguirIgnorando(estado: Ignorando, marca: Marcacao): Ignorando | null {
  if (marca.tipo === "abre" && marca.nome === estado.nome && !marca.sozinha) {
    return { ...estado, profundidade: estado.profundidade + 1 };
  }
  if (marca.tipo !== "fecha" || marca.nome !== estado.nome) return estado;
  const profundidade = estado.profundidade - 1;
  return profundidade > 0 ? { ...estado, profundidade } : null;
}

/** The customer text ready to become the ticket `description_html`. */
export function limparTextoDoCliente(bruto: unknown): string {
  const entrada = String(bruto ?? "").slice(0, LIMITES.entrada);
  const saida: string[] = [];
  const abertas: string[] = [];
  let disponivel = LIMITES.texto;
  let ignorando: Ignorando | null = null;

  for (const marca of percorrer(entrada)) {
    if (ignorando) {
      ignorando = seguirIgnorando(ignorando, marca);
      continue;
    }

    if (marca.tipo === "texto") {
      const pedaco = marca.valor.slice(0, disponivel);
      disponivel -= pedaco.length;
      saida.push(escaparTexto(pedaco));
      continue;
    }

    if (marca.tipo === "fecha") {
      const nome = TAGS_PERMITIDAS.get(marca.nome);
      const posicao = nome ? abertas.lastIndexOf(nome) : -1;
      if (posicao < 0) continue;
      while (abertas.length > posicao) saida.push(`</${abertas.pop()}>`);
      continue;
    }

    if (CONTEUDO_DESCARTADO.has(marca.nome)) {
      if (!marca.sozinha) ignorando = { nome: marca.nome, profundidade: 1 };
      continue;
    }

    const nome = TAGS_PERMITIDAS.get(marca.nome);
    // Unknown tag (span, table, img...): the markup goes away, the text stays.
    if (!nome) continue;
    if (nome === "br") {
      saida.push("<br />");
      continue;
    }
    const atributos = atributosDe(nome, marca.atributos);
    if (atributos === null) continue;
    saida.push(`<${nome}${atributos}>`);
    abertas.push(nome);
  }

  while (abertas.length) saida.push(`</${abertas.pop()}>`);

  const html = saida.join("");
  const sobrou = html.replace(/<[^>]*>/g, "").trim();
  if (!sobrou) return "<p></p>";
  if (TEM_BLOCO.test(html)) return html;
  return `<p>${html}</p>`;
}

const ENTIDADES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodificar(entidade: string, corpo: string): string {
  const nomeada = ENTIDADES[corpo.toLowerCase()];
  if (nomeada) return nomeada;
  if (!corpo.startsWith("#")) return entidade;
  const codigo =
    corpo.startsWith("#x") || corpo.startsWith("#X") ? parseInt(corpo.slice(2), 16) : Number(corpo.slice(1));
  if (!Number.isFinite(codigo) || codigo <= 0 || codigo > 0x10ffff) return entidade;
  return String.fromCodePoint(codigo);
}

/** The same text without markup: it is what feeds the product search. */
export function textoSemMarcacao(html: unknown): string {
  return String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,30});/g, (todo, corpo: string) =>
      decodificar(todo, corpo)
    )
    .replace(/\s+/g, " ")
    .trim();
}
