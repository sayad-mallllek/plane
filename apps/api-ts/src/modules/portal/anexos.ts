/**
 * The files the customer attaches to the request, in the portal.
 *
 * Two commitments guide the whole file:
 *
 *  1. **A single file path.** The portal attachment is the SAME attachment the
 *     team already sees on the ticket: `file_assets` for the binary (via `@utils/storage`,
 *     which writes to the configured S3 or to disk) and `issue_attachments` for the
 *     link to the ticket. No second folder, second table or second
 *     viewer.
 *  2. **The sender is an outsider.** No Plane account, no seat, no
 *     link to the team. So nothing the browser claims about the file
 *     counts by itself: the extension, the reported type and the first bytes must
 *     tell the same story, and the type we store is OURS, never what
 *     came in the form.
 *
 * What stays out is as important as what comes in: SVG and HTML run
 * script in the browser of whoever opens them, so they are refused even though they are "just an
 * image" and "just a text".
 */

import { randomUUID } from "crypto";
import prisma from "@db";
import { saveAsset, serveAsset } from "@utils/storage";

export type FamiliaDeAnexo = "imagem" | "video" | "audio" | "documento";

/**
 * The caps.
 *
 * 25 MB covers a phone photo, a screenshot and an official PDF with room to spare.
 * Video has its own band (100 MB) because a screen recording of the problem is
 * precisely the most useful attachment a customer sends, and the heaviest. Above
 * that the path is different (a Drive link in the description), not a 500 MB upload
 * going through the proxy.
 */
export const LIMITES_DE_ANEXO = {
  /** Files per request. */
  porSolicitacao: 5,
  tamanho: {
    padrao: 25 * 1024 * 1024,
    video: 100 * 1024 * 1024,
  },
  /** Uploads per account, so the portal does not become file hosting. */
  envios: { max: 20, janelaMs: 10 * 60_000 },
} as const;

/** Slack for the multipart header on top of the largest accepted file. */
export const TETO_DO_CORPO = LIMITES_DE_ANEXO.tamanho.video + 1024 * 1024;

/** Offset and bytes (in hex) that the format always carries at the start. */
type Assinatura = readonly [number, string];

type Formato = {
  readonly mime: string;
  readonly extensoes: readonly string[];
  readonly familia: FamiliaDeAnexo;
  /** Other types the browser usually reports for the same file. */
  readonly apelidos?: readonly string[];
  readonly assinaturas?: readonly Assinatura[];
  /** Own check, for a format that has no signature (plain text). */
  readonly confere?: (inicio: Uint8Array) => boolean;
};

/** Real text: no null byte and no look of markup. */
function pareceTexto(inicio: Uint8Array): boolean {
  if (inicio.includes(0)) return false;
  const comeco = new TextDecoder("utf-8", { fatal: false }).decode(inicio.slice(0, 64)).trimStart();
  return !comeco.startsWith("<");
}

const FORMATOS: readonly Formato[] = [
  // ── Image ────────────────────────────────────────────────────────────────
  { mime: "image/png", extensoes: ["png"], familia: "imagem", assinaturas: [[0, "89504e470d0a1a0a"]] },
  {
    mime: "image/jpeg",
    extensoes: ["jpg", "jpeg"],
    familia: "imagem",
    apelidos: ["image/jpg"],
    assinaturas: [[0, "ffd8ff"]],
  },
  {
    mime: "image/gif",
    extensoes: ["gif"],
    familia: "imagem",
    assinaturas: [
      [0, "474946383761"],
      [0, "474946383961"],
    ],
  },
  // RIFF at the start and "WEBP" at the eighth byte.
  { mime: "image/webp", extensoes: ["webp"], familia: "imagem", assinaturas: [[8, "57454250"]] },
  {
    mime: "image/heic",
    extensoes: ["heic", "heif"],
    familia: "imagem",
    apelidos: ["image/heif"],
    assinaturas: [
      [4, "6674797068656963"],
      [4, "667479706d696631"],
      [4, "6674797068656978"],
      [4, "667479706d736631"],
    ],
  },
  { mime: "image/bmp", extensoes: ["bmp"], familia: "imagem", assinaturas: [[0, "424d"]] },

  // ── Video ─────────────────────────────────────────────────────────────────
  { mime: "video/mp4", extensoes: ["mp4", "m4v"], familia: "video", assinaturas: [[4, "66747970"]] },
  { mime: "video/quicktime", extensoes: ["mov"], familia: "video", assinaturas: [[4, "66747970"]] },
  { mime: "video/webm", extensoes: ["webm"], familia: "video", assinaturas: [[0, "1a45dfa3"]] },
  { mime: "video/x-matroska", extensoes: ["mkv"], familia: "video", assinaturas: [[0, "1a45dfa3"]] },
  { mime: "video/3gpp", extensoes: ["3gp"], familia: "video", assinaturas: [[4, "66747970"]] },

  // ── Audio ─────────────────────────────────────────────────────────────────
  {
    mime: "audio/mpeg",
    extensoes: ["mp3"],
    familia: "audio",
    apelidos: ["audio/mp3"],
    assinaturas: [
      [0, "494433"],
      [0, "fffb"],
      [0, "fff3"],
      [0, "fff2"],
      [0, "fffa"],
    ],
  },
  { mime: "audio/ogg", extensoes: ["ogg", "oga"], familia: "audio", assinaturas: [[0, "4f676753"]] },
  {
    mime: "audio/wav",
    extensoes: ["wav"],
    familia: "audio",
    apelidos: ["audio/x-wav", "audio/wave"],
    assinaturas: [[8, "57415645"]],
  },
  { mime: "audio/mp4", extensoes: ["m4a"], familia: "audio", assinaturas: [[4, "66747970"]] },

  // ── Document ─────────────────────────────────────────────────────────────
  { mime: "application/pdf", extensoes: ["pdf"], familia: "documento", assinaturas: [[0, "255044462d"]] },
  { mime: "text/plain", extensoes: ["txt", "log"], familia: "documento", confere: pareceTexto },
  {
    mime: "text/csv",
    extensoes: ["csv"],
    familia: "documento",
    apelidos: ["application/csv", "text/plain"],
    confere: pareceTexto,
  },
  // The Office XML formats are ZIP inside (PK\x03\x04); the old ones (.doc,
  // .xls) and the macro ones (.docm) stay out: they carry code.
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensoes: ["docx"],
    familia: "documento",
    assinaturas: [[0, "504b0304"]],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensoes: ["xlsx"],
    familia: "documento",
    assinaturas: [[0, "504b0304"]],
  },
] as const;

const POR_EXTENSAO: ReadonlyMap<string, Formato> = new Map(
  FORMATOS.flatMap((formato) => formato.extensoes.map((extensao) => [extensao, formato] as const))
);

/** What the customer sees on screen when the type is wrong: the same list as above, in plain words. */
export const TIPOS_EM_PORTUGUES = "image, video, audio, PDF, text, spreadsheet or Word document";

/** Enough bytes to recognize any signature in the table. */
const BYTES_DE_RECONHECIMENTO = 64;

export type ArquivoRecebido = {
  nome: string;
  tipoInformado: string;
  tamanho: number;
  inicio: Uint8Array;
};

export type ConferenciaDoArquivo =
  | { aceito: true; nome: string; tipo: string; familia: FamiliaDeAnexo }
  | { aceito: false; situacao: 400 | 413 | 415; detalhe: string };

/** File name without path, without control characters and of a sensible length. */
export function nomeSeguro(bruto: unknown): string {
  const semCaminho =
    String(bruto ?? "")
      .split(/[\\/]/)
      .pop() ?? "";
  const limpo = semCaminho
    // oxlint-disable-next-line no-control-regex -- that is the point: control characters are removed.
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return limpo || "arquivo";
}

function extensaoDe(nome: string): string {
  const partes = nome.toLowerCase().split(".");
  return partes.length > 1 ? partes.pop()! : "";
}

function hexDe(bytes: Uint8Array, deslocamento: number, quantidade: number): string {
  return Array.from(bytes.slice(deslocamento, deslocamento + quantidade))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Do the first bytes confirm the format? */
function assinaturaConfere(formato: Formato, inicio: Uint8Array): boolean {
  if (formato.confere) return formato.confere(inicio);
  const assinaturas = formato.assinaturas ?? [];
  if (!assinaturas.length) return true;
  return assinaturas.some(([deslocamento, esperado]) => hexDe(inicio, deslocamento, esperado.length / 2) === esperado);
}

/** Does the type reported by the browser match the format of the extension? */
function tipoInformadoConfere(formato: Formato, informado: string): boolean {
  const tipo = informado.toLowerCase().split(";")[0]!.trim();
  // No guess at all: the browser did not recognize it, and the extension decides.
  if (!tipo || tipo === "application/octet-stream") return true;
  return tipo === formato.mime || (formato.apelidos ?? []).includes(tipo);
}

function tetoDe(familia: FamiliaDeAnexo): number {
  return familia === "video" ? LIMITES_DE_ANEXO.tamanho.video : LIMITES_DE_ANEXO.tamanho.padrao;
}

const emMegabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

/**
 * Can the file come in?
 *
 * The order of the questions is the order of cost: what can be refused without looking at the
 * content comes first.
 */
export function conferirArquivo(arquivo: ArquivoRecebido): ConferenciaDoArquivo {
  const nome = nomeSeguro(arquivo.nome);
  if (arquivo.tamanho <= 0) return { aceito: false, situacao: 400, detalhe: "The file arrived empty." };

  const formato = POR_EXTENSAO.get(extensaoDe(nome));
  const recusaDeTipo = {
    aceito: false as const,
    situacao: 415 as const,
    detalhe: `File type not accepted. Send ${TIPOS_EM_PORTUGUES}.`,
  };
  if (!formato) return recusaDeTipo;
  if (!tipoInformadoConfere(formato, arquivo.tipoInformado)) return recusaDeTipo;

  const teto = tetoDe(formato.familia);
  if (arquivo.tamanho > teto) {
    return {
      aceito: false,
      situacao: 413,
      detalhe:
        `The file exceeds the limit of ${emMegabytes(teto)} MB. ` +
        `Video goes up to ${emMegabytes(LIMITES_DE_ANEXO.tamanho.video)} MB; ` +
        `the others, up to ${emMegabytes(LIMITES_DE_ANEXO.tamanho.padrao)} MB.`,
    };
  }

  // Last and most expensive: does the content contradict the extension?
  if (!assinaturaConfere(formato, arquivo.inicio)) {
    return {
      aceito: false,
      situacao: 415,
      detalhe: "The file content does not match its extension.",
    };
  }

  return { aceito: true, nome, tipo: formato.mime, familia: formato.familia };
}

// ── Storage and reading ─────────────────────────────────────────────────────────

/** The attachment as the customer sees it: name, size and when it was sent. */
export type AnexoDoPortal = {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  enviado_em: string | null;
};

/** Entity 2 = ticket, the same one the team upload uses (see modules/asset). */
export const ENTIDADE_CHAMADO = 2;
const ORIGEM = "portal";

/** The `issue_attachments` record in the format the portal shows. */
export function anexoDoChamado(anexo: { id: string; attributes: unknown; createdAt: Date | null }): AnexoDoPortal {
  const atributos = (anexo.attributes ?? {}) as Record<string, unknown>;
  return {
    id: anexo.id,
    nome: typeof atributos.name === "string" ? atributos.name : "arquivo",
    tipo: typeof atributos.type === "string" ? atributos.type : "application/octet-stream",
    tamanho: typeof atributos.size === "number" ? atributos.size : 0,
    enviado_em: anexo.createdAt?.toISOString() ?? null,
  };
}

export async function anexosDaSolicitacao(issueId: string): Promise<AnexoDoPortal[]> {
  const anexos = await prisma.issueAttachment.findMany({
    where: { issueId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, attributes: true, createdAt: true },
  });
  return anexos.map(anexoDoChamado);
}

/**
 * How many attachments already count toward the limit. Without `interacaoId`, those of the whole
 * request (the opening); with it, only those uploaded with that customer
 * reply: each reply has its own limit, like the opening.
 */
export function contarAnexos(issueId: string, interacaoId?: string | null): Promise<number> {
  const daInteracao = interacaoId ? { attributes: { path: ["interacao"], equals: interacaoId } } : {};
  return prisma.issueAttachment.count({ where: { issueId, deletedAt: null, ...daInteracao } });
}

/** Bytes that are enough to recognize the format, without loading the whole file. */
export async function primeirosBytes(arquivo: Blob): Promise<Uint8Array> {
  return new Uint8Array(await arquivo.slice(0, BYTES_DE_RECONHECIMENTO).arrayBuffer());
}

/**
 * Saves the binary and ties the attachment to the ticket.
 *
 * The key in storage is the `file_assets` id, exactly as in the team
 * upload; that is what makes the `/assets/v2/.../:asset_id/` route serve this file
 * with no special case for the portal.
 */
export async function guardarAnexo(dados: {
  issueId: string;
  projectId: string;
  workspaceId: string;
  arquivo: Blob;
  nome: string;
  tipo: string;
  tamanho: number;
  /** The customer reply the file belongs to, when it is not from the opening. */
  interacao?: string | null;
}): Promise<AnexoDoPortal> {
  const id = randomUUID();
  const atributos = {
    name: dados.nome,
    type: dados.tipo,
    size: dados.tamanho,
    origem: ORIGEM,
    ...(dados.interacao ? { interacao: dados.interacao } : {}),
  };

  await prisma.fileAsset.create({
    data: {
      id,
      workspaceId: dados.workspaceId,
      projectId: dados.projectId,
      entityType: ENTIDADE_CHAMADO,
      entityId: dados.issueId,
      asset: `issues/${dados.issueId}/portal/${id}`,
      size: dados.tamanho,
      mimeType: dados.tipo,
      attributes: atributos,
      isUploaded: false,
    },
  });

  await saveAsset(id, dados.arquivo);
  await prisma.fileAsset.update({ where: { id }, data: { isUploaded: true } });

  const anexo = await prisma.issueAttachment.create({
    data: {
      issueId: dados.issueId,
      workspaceId: dados.workspaceId,
      projectId: dados.projectId,
      // The file_asset id: it is what the team download route resolves.
      asset: id,
      attributes: atributos,
      externalSource: ORIGEM,
    },
    select: { id: true, attributes: true, createdAt: true },
  });
  return anexoDoChamado(anexo);
}

/**
 * The file back to the customer, always as a download.
 *
 * Never inline: the portal is public, and serving content uploaded from outside on the same
 * origin as the page is an invitation to turn an attachment into a page of ours.
 */
export async function servirAnexoDoCliente(issueId: string, anexoId: string): Promise<Response | null> {
  const anexo = await prisma.issueAttachment.findFirst({
    where: { id: anexoId, issueId, deletedAt: null },
    select: { id: true, asset: true, attributes: true },
  });
  if (!anexo) return null;
  const { nome, tipo } = anexoDoChamado({ ...anexo, createdAt: null });
  const resposta = await serveAsset(anexo.asset, tipo);
  if (!resposta) return null;

  const cabecalhos = new Headers(resposta.headers);
  const nomeAscii = nome.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  cabecalhos.set(
    "Content-Disposition",
    `attachment; filename="${nomeAscii}"; filename*=UTF-8''${encodeURIComponent(nome)}`
  );
  cabecalhos.set("X-Content-Type-Options", "nosniff");
  cabecalhos.set("Cache-Control", "private, max-age=0, no-store");
  return new Response(resposta.body, { status: resposta.status, headers: cabecalhos });
}
