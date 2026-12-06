/**
 * HTTP client for the "Quality AI" service (InteligenciaArtificial repository):
 * the search in the Quality wiki (Wiki.js), the content of a page and the question
 * to the AI, which answers from that wiki's knowledge base.
 *
 * The service requires no authentication (SIART calls it straight from the browser). Here it
 * is called by the server so the customer's text leaves through a single path,
 * recorded in the LGPD trail.
 *
 * No function throws: a service that is down, a malformed response or a timeout
 * becomes `null`, and the caller returns an empty list or a null suggestion.
 * Opening a request must not depend on the AI being up.
 *
 * The configuration is read on every call, like the requirements AI's: changing the
 * address takes effect without a rebuild.
 */

export type ConfigDaIaDaQuality = {
  /** Service base address, without a trailing slash. */
  urlDaIa: string;
  /** Public wiki address: only for a page the report cannot open. */
  urlDaWiki: string;
  /** Quality report address, where the person opens the document by id. */
  urlDoInforme: string;
  /** Limit for search and page reads: calls that run while the person types. */
  tempoLimiteMs: number;
  /**
   * Limit for the AI answer. This is a different wait: the person clicked "Suggest
   * solution" and the model writes the whole answer before returning.
   */
  tempoLimiteDaRespostaMs: number;
};

const URL_DA_IA_PADRAO = "https://ia.qualitysistemas.inf.br";
const URL_DA_WIKI_PADRAO = "https://wiki.qualitysistemas.inf.br";
const URL_DO_INFORME_PADRAO = "https://informe.qualitysistemas.inf.br";
const TEMPO_LIMITE_PADRAO_MS = 6000;
const TEMPO_LIMITE_DA_RESPOSTA_PADRAO_MS = 30000;

type Ambiente = Record<string, string | undefined>;

const readUrl = (valor: string | undefined, padrao: string) => (valor ?? "").trim().replace(/\/+$/, "") || padrao;

const readMs = (valor: string | undefined, padrao: number) => {
  const n = Number((valor ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : padrao;
};

export const readConfigDaIaDaQuality = (env: Ambiente = process.env): ConfigDaIaDaQuality => ({
  urlDaIa: readUrl(env.IA_DA_QUALITY_URL, URL_DA_IA_PADRAO),
  urlDaWiki: readUrl(env.WIKI_DA_QUALITY_URL, URL_DA_WIKI_PADRAO),
  urlDoInforme: readUrl(env.INFORME_DA_QUALITY_URL, URL_DO_INFORME_PADRAO),
  tempoLimiteMs: readMs(env.IA_DA_QUALITY_TIMEOUT_MS, TEMPO_LIMITE_PADRAO_MS),
  tempoLimiteDaRespostaMs: readMs(env.IA_DA_QUALITY_RESPOSTA_TIMEOUT_MS, TEMPO_LIMITE_DA_RESPOSTA_PADRAO_MS),
});

/** The service host, for the audit trail (no path or query). */
export const readDestino = (config: ConfigDaIaDaQuality) => config.urlDaIa.replace(/^[a-z]+:\/\//i, "").split("/")[0];

/** Makes the call and returns the JSON; any failure becomes `null`, with a log warning. */
async function fetchJson(url: string, init: RequestInit, tempoLimiteMs: number): Promise<unknown> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(tempoLimiteMs) });
    if (res.ok) return await res.json();
    console.warn(`[wiki-sugestoes] Quality AI answered ${res.status} for ${new URL(url).pathname}.`);
    return null;
  } catch (e: any) {
    console.warn(`[wiki-sugestoes] Quality AI did not respond at ${new URL(url).pathname}:`, e?.message ?? e);
    return null;
  }
}

/** `GET /api/wiki/search?q=`: the raw body, for the rules to read. */
export const searchWiki = (config: ConfigDaIaDaQuality, consulta: string) =>
  fetchJson(`${config.urlDaIa}/api/wiki/search?q=${encodeURIComponent(consulta)}`, {}, config.tempoLimiteMs);

/** `GET /api/wiki/document/:id`: the document, or `null`. */
export const findDocumentoDaWiki = async (
  config: ConfigDaIaDaQuality,
  id: string
): Promise<{ title: string; content: string } | null> => {
  const corpo = (await fetchJson(
    `${config.urlDaIa}/api/wiki/document/${encodeURIComponent(id)}`,
    {},
    config.tempoLimiteMs
  )) as { document?: { title?: unknown; content?: unknown } } | null;
  const documento = corpo?.document;
  if (!documento) return null;
  return {
    title: typeof documento.title === "string" ? documento.title : "",
    content: typeof documento.content === "string" ? documento.content : "",
  };
};

/** `GET /api/wiki/documents`: the list of pages (id and path), the raw body. */
export const listDocumentosDaWiki = (config: ConfigDaIaDaQuality) =>
  fetchJson(`${config.urlDaIa}/api/wiki/documents`, {}, config.tempoLimiteMs);

/** `POST /api/ai/query {question}`: the raw AI response body, for the rules to read. */
export const askIaDaQuality = (config: ConfigDaIaDaQuality, question: string) =>
  fetchJson(
    `${config.urlDaIa}/api/ai/query`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) },
    config.tempoLimiteDaRespostaMs
  );
