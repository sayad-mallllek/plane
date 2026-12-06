/**
 * How the plugin gateway proxy returns the plugin backend's response.
 *
 * Passing `resp.body` (a stream) on every response forces Bun to respond with
 * `Transfer-Encoding: chunked`. Plane's nginx talks to api-ts over HTTP/1.0,
 * which has no chunked: on large responses it returned the JSON with a
 * "Content-Length: 0" stuck on the end, and the browser's `JSON.parse` blew up.
 * Only what is truly a continuous stream (SSE) needs streaming; the rest goes with the
 * known size.
 */

const CABECALHOS_DE_TRANSPORTE = ["transfer-encoding", "content-encoding", "connection", "content-length"];

export const isRespostaEmFluxo = (contentType: string | null): boolean =>
  (contentType ?? "").toLowerCase().includes("text/event-stream");

/** Plugin backend headers, without the transport ones, with the correlation id. */
export function buildProxyResponseHeaders(headers: Headers, correlationId: string): Record<string, string> {
  const saida: Record<string, string> = {};
  headers.forEach((valor, nome) => {
    if (!CABECALHOS_DE_TRANSPORTE.includes(nome.toLowerCase())) saida[nome] = valor;
  });
  saida["X-Correlation-Id"] = correlationId;
  return saida;
}
