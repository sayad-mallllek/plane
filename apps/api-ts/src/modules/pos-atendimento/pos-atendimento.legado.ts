/**
 * Translation of the service desk follow-up into `pos_atendimentos`. Pure: the script
 * `scripts/import-pos-atendimento.ts` reads MySQL (or the `pos-N` comments the old
 * importer saved) and writes; here we only decide what.
 */
import { CLASSIFICACAO, EXPECTATIVA, MEIO_CONTATO, isCodigoDe } from "@modules/pos-atendimento/pos-atendimento.codes";

/** Row of the service desk `posatendimento` table. */
export type LinhaDoSac = {
  posatendimento_id: number;
  posatendimento_chamados_id: number;
  posatendimento_usuarios_id: number | null;
  posatendimento_data: Date | string | null;
  posatendimento_tipo: number | null;
  posatendimento_observacao: string | null;
  posatendimento_solucao: number | null;
  posatendimento_satisfacao: number | null;
  posatendimento_verificado: number | null;
  posatendimento_usuarios_id_qualidade: number | null;
  pos_atendimento_observacao_qualidade: string | null;
};

/** `pos-N` comment saved by §12 of the old importer (`migrate-sac.ts`). */
export type ComentarioPos = {
  issueId: string;
  externalId: string | null;
  actorId: string | null;
  createdAt: Date;
  commentStripped: string | null;
  commentJson: unknown;
};

const PREFIXO_QUALIDADE = "Qualidade: ";

const readCodigo = <T extends Record<string, number>>(tabela: T, valor: unknown): T[keyof T] | null =>
  isCodigoDe(tabela, valor) ? valor : null;

/** Legacy text: no tags, no extra whitespace, Unix line breaks. */
export const normalizeTextoLegado = (valor: unknown): string =>
  String(valor ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((linha) => linha.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

const toDate = (valor: Date | string | null): Date => {
  const data = valor ? new Date(valor) : new Date(0);
  return Number.isNaN(data.getTime()) ? new Date(0) : data;
};

/**
 * MySQL row → record. The legacy system does not store WHEN it was verified: a
 * verified record gets the date of the contact itself.
 */
export function mapLinhaDoSac(linha: LinhaDoSac) {
  const recordedAt = toDate(linha.posatendimento_data);
  const isVerificado = linha.posatendimento_verificado === 1;
  return {
    legacyId: linha.posatendimento_id,
    expectativa: readCodigo(EXPECTATIVA, linha.posatendimento_solucao),
    classificacao: readCodigo(CLASSIFICACAO, linha.posatendimento_satisfacao),
    meioContato: readCodigo(MEIO_CONTATO, linha.posatendimento_tipo),
    observacao: normalizeTextoLegado(linha.posatendimento_observacao),
    recordedAt,
    verifiedAt: isVerificado ? recordedAt : null,
    verificationComment: normalizeTextoLegado(linha.pos_atendimento_observacao_qualidade) || null,
    legacyRecordedBy: linha.posatendimento_usuarios_id || null,
    legacyVerifiedBy: linha.posatendimento_usuarios_id_qualidade || null,
  };
}

export type PosDoSac = ReturnType<typeof mapLinhaDoSac>;

type MetadataDoComentario = { tipo?: unknown; satisfacao?: unknown; verificado?: unknown };

const readMetadata = (json: unknown): MetadataDoComentario =>
  ((json as { metadata?: MetadataDoComentario } | null)?.metadata ?? {}) as MetadataDoComentario;

/**
 * `pos-N` comment → record, without MySQL. The 1st line is the header the
 * importer wrote; the "Qualidade: ..." line is the verification note; the rest is
 * the contact note. The expectation was saved as a boolean and lost:
 * it stays null.
 */
export function mapComentarioPos(comentario: ComentarioPos) {
  const numero = /^pos-(\d+)$/.exec(comentario.externalId ?? "");
  if (!numero) return null;
  const meta = readMetadata(comentario.commentJson);
  const [, ...linhas] = (comentario.commentStripped ?? "").split("\n");
  const qualidade = linhas.find((l) => l.startsWith(PREFIXO_QUALIDADE));
  return {
    legacyId: Number(numero[1]),
    issueId: comentario.issueId,
    expectativa: null,
    classificacao: readCodigo(CLASSIFICACAO, meta.satisfacao),
    meioContato: readCodigo(MEIO_CONTATO, meta.tipo),
    observacao: normalizeTextoLegado(linhas.filter((l) => l !== qualidade).join("\n")),
    recordedById: comentario.actorId,
    recordedAt: comentario.createdAt,
    verifiedAt: meta.verificado === true ? comentario.createdAt : null,
    verificationComment: qualidade ? normalizeTextoLegado(qualidade.slice(PREFIXO_QUALIDADE.length)) || null : null,
  };
}

export type PosDoComentario = NonNullable<ReturnType<typeof mapComentarioPos>>;

/** service desk ticket → issue; visit ticket whose follow-up was done through the visit → visit. */
export type MapasDoSac = { chamados: Map<number, string>; visitas: Map<number, string> };

export function resolveAlvoDoSac(
  chamadoId: number,
  { chamados, visitas }: MapasDoSac
): { issueId: string } | { visitId: string } | null {
  const visitId = visitas.get(chamadoId);
  if (visitId) return { visitId };
  const issueId = chamados.get(chamadoId);
  return issueId ? { issueId } : null;
}

/**
 * The service desk allowed more than one follow-up per ticket (220 rows). Here it is one per
 * ticket or visit: the most recent (highest id) is kept, the others are reported.
 */
export function keepOnePorAlvo<T extends { legacyId: number; alvo: string }>(itens: T[]) {
  const ordenados = itens.toSorted((a, b) => b.legacyId - a.legacyId);
  const vistos = new Set<string>();
  const mantidos: T[] = [];
  const descartados: T[] = [];
  ordenados.forEach((item) => {
    const destino = vistos.has(item.alvo) ? descartados : mantidos;
    destino.push(item);
    vistos.add(item.alvo);
  });
  return { mantidos, descartados };
}
