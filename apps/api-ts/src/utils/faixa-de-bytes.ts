/**
 * Chunked file delivery (`Range: bytes=...`, RFC 9110).
 *
 * Without this the server sent the whole file on every request: the player could not
 * seek the video to another point and Safari refused to play
 * (it requires the 206 response). One range per request; requests with several
 * ranges get the whole file, which the spec allows.
 */

export type Faixa = { inicio: number; fim: number };

/** The range request can be served (`Faixa`), cannot (`"fora"`) or does not exist (`null`). */
export type FaixaPedida = Faixa | "fora" | null;

type Fonte = { size: number; slice: (inicio?: number, fim?: number) => Blob };

const UMA_FAIXA = /^bytes=(\d*)-(\d*)$/;

type Leitor = (a: number, b: number, tamanho: number) => FaixaPedida;

const toFaixa = (inicio: number, fim: number, tamanho: number): FaixaPedida =>
  inicio > fim || inicio >= tamanho ? "fora" : { inicio, fim: Math.min(fim, tamanho - 1) };

/** By form: `a-b`, `a-` (to the end) and `-n` (the last n bytes). */
const LEITOR_POR_FORMA: Record<string, Leitor> = {
  completa: (a, b, tamanho) => toFaixa(a, b, tamanho),
  aberta: (a, _b, tamanho) => toFaixa(a, tamanho - 1, tamanho),
  sufixo: (_a, b, tamanho) => (b === 0 ? "fora" : toFaixa(Math.max(tamanho - b, 0), tamanho - 1, tamanho)),
};

const readForma = (a: string, b: string): string | null => {
  if (a && b) return "completa";
  if (a) return "aberta";
  return b ? "sufixo" : null;
};

export function parseFaixa(cabecalho: string | null | undefined, tamanho: number): FaixaPedida {
  const partes = UMA_FAIXA.exec((cabecalho ?? "").trim());
  if (!partes) return null;
  const forma = readForma(partes[1]!, partes[2]!);
  if (!forma) return null;
  return LEITOR_POR_FORMA[forma]!(Number(partes[1]), Number(partes[2]), tamanho);
}

/**
 * The request that counts as file access (LGPD audit): the whole file or the
 * one that starts at the first byte. The others are the player fetching the rest.
 */
export const isInicioDoArquivo = (cabecalho: string | null | undefined): boolean =>
  !cabecalho || cabecalho.trim().startsWith("bytes=0-");

const CACHE = "public, max-age=31536000";

/**
 * Cap of each chunk. The chunk is read into memory (the body of `S3File.slice`
 * served by Bun ignores the end and used to send the rest of the file), so it has a
 * limited size; the player asks for the next one on its own, as the spec allows.
 */
export const FAIXA_MAXIMA = 8 * 1024 * 1024;

const limitFaixa = (faixa: Faixa, faixaMaxima: number): Faixa => ({
  inicio: faixa.inicio,
  fim: Math.min(faixa.fim, faixa.inicio + faixaMaxima - 1),
});

type OpcoesDaResposta = { mimeType: string; range: string | null | undefined; faixaMaxima?: number };

export async function buildRespostaDoArquivo(
  fonte: Fonte,
  { mimeType, range, faixaMaxima = FAIXA_MAXIMA }: OpcoesDaResposta
): Promise<Response> {
  const base = { "Content-Type": mimeType, "Cache-Control": CACHE, "Accept-Ranges": "bytes" };
  const pedida = parseFaixa(range, fonte.size);
  if (pedida === "fora")
    return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${fonte.size}` } });
  if (!pedida)
    return new Response(fonte.slice(), { status: 200, headers: { ...base, "Content-Length": String(fonte.size) } });
  const faixa = limitFaixa(pedida, faixaMaxima);
  const pedaco = await fonte.slice(faixa.inicio, faixa.fim + 1).arrayBuffer();
  return new Response(pedaco, {
    status: 206,
    headers: {
      ...base,
      "Content-Range": `bytes ${faixa.inicio}-${faixa.fim}/${fonte.size}`,
      "Content-Length": String(pedaco.byteLength),
    },
  });
}
