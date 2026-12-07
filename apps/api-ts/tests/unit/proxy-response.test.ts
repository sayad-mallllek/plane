/**
 * Response from a plugin's backend returned by the gateway proxy.
 *
 * The proxy ALWAYS passed the body along as a stream (`resp.body`). With Plane's nginx
 * speaking HTTP/1.0 with api-ts, the stream comes back without a length and the browser receives a
 * "Content-Length: 0" stuck at the end of the JSON — the "Situação por entidade" tab broke
 * with `Unexpected non-whitespace character after JSON` on the 169 KB response.
 * Now only what is truly a continuous stream (SSE) keeps streaming; the rest goes with a
 * known length.
 */
import { describe, expect, it } from "bun:test";
import { buildProxyResponseHeaders, isRespostaEmFluxo } from "@utils/proxy-response";

describe("isRespostaEmFluxo", () => {
  it("only SSE keeps streaming", () => {
    expect(isRespostaEmFluxo("text/event-stream")).toBe(true);
    expect(isRespostaEmFluxo("text/event-stream; charset=utf-8")).toBe(true);
    expect(isRespostaEmFluxo("application/json;charset=utf-8")).toBe(false);
    expect(isRespostaEmFluxo(null)).toBe(false);
  });
});

describe("buildProxyResponseHeaders", () => {
  it("discards the transport headers and stamps the correlation id", () => {
    const headers = new Headers({
      "content-type": "application/json",
      "content-length": "10",
      "transfer-encoding": "chunked",
      connection: "keep-alive",
      "x-custom": "ok",
    });
    const saida = buildProxyResponseHeaders(headers, "abc-123");
    expect(saida["content-type"]).toBe("application/json");
    expect(saida["x-custom"]).toBe("ok");
    expect(saida["X-Correlation-Id"]).toBe("abc-123");
    expect(Object.keys(saida).map((k) => k.toLowerCase())).not.toContain("content-length");
    expect(Object.keys(saida).map((k) => k.toLowerCase())).not.toContain("transfer-encoding");
    expect(Object.keys(saida).map((k) => k.toLowerCase())).not.toContain("connection");
  });
});
