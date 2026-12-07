/**
 * File delivery in chunks (`Range: bytes=...`): it is what lets the player seek
 * through the video and Safari play it. No database: the source is a Blob.
 */
import { describe, expect, it } from "bun:test";
import { buildRespostaDoArquivo, isInicioDoArquivo, parseFaixa } from "@utils/faixa-de-bytes";

const TAMANHO = 1000;

describe("parseFaixa", () => {
  it("without a header, or in a format that is not bytes, delivers the whole file", () => {
    expect(parseFaixa(null, TAMANHO)).toBeNull();
    expect(parseFaixa("items=0-1", TAMANHO)).toBeNull();
    expect(parseFaixa("bytes=0-1,5-6", TAMANHO)).toBeNull();
  });

  it("reads start and end, open start, and suffix", () => {
    expect(parseFaixa("bytes=0-99", TAMANHO)).toEqual({ inicio: 0, fim: 99 });
    expect(parseFaixa("bytes=500-", TAMANHO)).toEqual({ inicio: 500, fim: 999 });
    expect(parseFaixa("bytes=-200", TAMANHO)).toEqual({ inicio: 800, fim: 999 });
  });

  it("an end beyond the file is cut at the last byte", () => {
    expect(parseFaixa("bytes=900-5000", TAMANHO)).toEqual({ inicio: 900, fim: 999 });
  });

  it("a range outside the file or inverted cannot be served", () => {
    expect(parseFaixa("bytes=1000-", TAMANHO)).toBe("fora");
    expect(parseFaixa("bytes=5-2", TAMANHO)).toBe("fora");
    expect(parseFaixa("bytes=-0", TAMANHO)).toBe("fora");
  });
});

describe("buildRespostaDoArquivo", () => {
  const fonte = new Blob([new Uint8Array(TAMANHO).map((_, i) => i % 256)]);

  it("no range: 200 with the whole file and the notice that it accepts chunks", async () => {
    const r = await buildRespostaDoArquivo(fonte, { mimeType: "video/mp4", range: null });
    expect(r.status).toBe(200);
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(r.headers.get("content-length")).toBe(String(TAMANHO));
    expect(r.headers.get("content-type")).toBe("video/mp4");
    expect((await r.arrayBuffer()).byteLength).toBe(TAMANHO);
  });

  it("with a range: 206 with only the requested chunk", async () => {
    const r = await buildRespostaDoArquivo(fonte, { mimeType: "video/mp4", range: "bytes=10-19" });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe(`bytes 10-19/${TAMANHO}`);
    expect(r.headers.get("content-length")).toBe("10");
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  });

  it("range outside the file: 416 stating the size", async () => {
    const r = await buildRespostaDoArquivo(fonte, { mimeType: "video/mp4", range: "bytes=5000-" });
    expect(r.status).toBe(416);
    expect(r.headers.get("content-range")).toBe(`bytes */${TAMANHO}`);
  });

  it("an open range on a large file comes out as a limited chunk, and the player requests the rest", async () => {
    const r = await buildRespostaDoArquivo(fonte, { mimeType: "video/mp4", range: "bytes=100-", faixaMaxima: 50 });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe(`bytes 100-149/${TAMANHO}`);
    expect((await r.arrayBuffer()).byteLength).toBe(50);
  });

  it("delivers only the chunk even when the source stream ignores the end (S3 on Bun)", async () => {
    // Served as a body, `S3File.slice(a, b)` goes to the end of the file; arrayBuffer cuts it right.
    const fonteDoS3 = {
      size: TAMANHO,
      slice: (inicio?: number, fim?: number) =>
        Object.assign(fonte.slice(inicio), { arrayBuffer: () => fonte.slice(inicio, fim).arrayBuffer() }),
    };
    const r = await buildRespostaDoArquivo(fonteDoS3, { mimeType: "video/mp4", range: "bytes=20-29" });
    const reembalada = new Response(r.body, { status: r.status, headers: r.headers });
    expect((await reembalada.arrayBuffer()).byteLength).toBe(10);
  });
});

describe("isInicioDoArquivo", () => {
  it("the access counts once: no range or a range starting at zero", () => {
    expect(isInicioDoArquivo(null)).toBe(true);
    expect(isInicioDoArquivo("bytes=0-")).toBe(true);
    expect(isInicioDoArquivo("bytes=0-1")).toBe(true);
    expect(isInicioDoArquivo("bytes=1024-")).toBe(false);
    expect(isInicioDoArquivo("bytes=-500")).toBe(false);
  });
});
