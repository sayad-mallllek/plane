/**
 * Pure message board rules: validation of what arrives on creation and
 * editing, validity, history period and home section order. Nothing here
 * touches the database; the service orchestrates and the DAO queries.
 */
import { inicioRecebido, vencimentoRecebido } from "@utils/prazo";

export type MuralFieldError = { path: string; message: string };

/** What the service writes, already with Prisma names. */
export type RecadoData = Partial<{
  title: string;
  descriptionHtml: string;
  descriptionStripped: string;
  isPinned: boolean;
  isRequired: boolean;
  isActive: boolean;
  expiresAt: Date | null;
  attachmentId: string | null;
}>;

type ValidateOptions = { partial: boolean; now: Date };

const TITULO_MAXIMO = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An image pasted in the editor has no text, but it is content: a message with only
// the event poster is a valid message.
const MIDIA = /<(img|image-component)\b/i;

export const stripHtml = (html: string): string =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const hasOwn = (body: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(body, key);

type FieldReader = (valor: unknown, data: RecadoData, now: Date) => MuralFieldError | null;

const readTitle: FieldReader = (valor, data) => {
  const title = typeof valor === "string" ? valor.trim() : "";
  if (!title) return { path: "title", message: "Enter the message title." };
  if (title.length > TITULO_MAXIMO) return { path: "title", message: "Use at most 200 characters in the title." };
  data.title = title;
  return null;
};

const readDescription: FieldReader = (valor, data) => {
  const html = typeof valor === "string" ? valor : "";
  const texto = stripHtml(html);
  if (!texto && !MIDIA.test(html)) return { path: "description_html", message: "Write the message." };
  data.descriptionHtml = html;
  data.descriptionStripped = texto;
  return null;
};

const readExpiresAt: FieldReader = (valor, data, now) => {
  if (valor === null || valor === undefined || valor === "") {
    data.expiresAt = null;
    return null;
  }
  const instante = vencimentoRecebido(valor);
  if (!instante) return { path: "expires_at", message: "Invalid expiry date." };
  if (instante.getTime() <= now.getTime())
    return { path: "expires_at", message: "The expiry must be a future date." };
  data.expiresAt = instante;
  return null;
};

const readAttachment: FieldReader = (valor, data) => {
  if (valor === null || valor === undefined || valor === "") {
    data.attachmentId = null;
    return null;
  }
  if (typeof valor !== "string" || !UUID.test(valor)) return { path: "attachment_id", message: "Invalid attachment." };
  data.attachmentId = valor;
  return null;
};

const readFlag =
  (campo: "isPinned" | "isRequired" | "isActive"): FieldReader =>
  (valor, data) => {
    data[campo] = valor === true;
    return null;
  };

/** Body field → reader. The order is the order of the error messages. */
const LEITORES: Record<string, FieldReader> = {
  title: readTitle,
  description_html: readDescription,
  expires_at: readExpiresAt,
  attachment_id: readAttachment,
  is_pinned: readFlag("isPinned"),
  is_required: readFlag("isRequired"),
  is_active: readFlag("isActive"),
};

// On creation, title and text are read even when absent, so the omission becomes a field error.
const OBRIGATORIOS_NA_CRIACAO = new Set(["title", "description_html"]);

/**
 * Validates the message body and translates it to the database format. On edit
 * (`partial`) only what came in the body is read; `null` clears expiry and attachment.
 */
export function validateRecadoInput(
  body: Record<string, unknown>,
  { partial, now }: ValidateOptions
): { data: RecadoData; errors: MuralFieldError[] } {
  const data: RecadoData = {};
  const isLido = (campo: string) => hasOwn(body, campo) || (!partial && OBRIGATORIOS_NA_CRIACAO.has(campo));
  const errors = Object.entries(LEITORES)
    .filter(([campo]) => isLido(campo))
    .map(([campo, ler]) => ler(body[campo], data, now))
    .filter((e): e is MuralFieldError => e !== null);
  return { data, errors };
}

/** Message that still counts for the home and for the entry notice. */
export const isRecadoVigente = (r: { isActive: boolean; expiresAt: Date | null }, now: Date): boolean =>
  r.isActive && (!r.expiresAt || r.expiresAt.getTime() > now.getTime());

/** `publishedAt` filter of the history. A plain date covers the whole day in the office time zone. */
export function buildPeriodoDoMural(query: { desde?: unknown; ate?: unknown }): { gte?: Date; lte?: Date } | undefined {
  const gte = query.desde ? inicioRecebido(query.desde) : null;
  const lte = query.ate ? vencimentoRecebido(query.ate) : null;
  const periodo = { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
  return Object.keys(periodo).length ? periodo : undefined;
}

type RecadoDaHome = { isPinned: boolean; isRead: boolean; publishedAt: Date };

const pesoNaHome = (r: RecadoDaHome) => (r.isRead ? 0 : 2) + (r.isPinned ? 1 : 0);

const isSempreVisivel = (r: RecadoDaHome) => !r.isRead || r.isPinned;

/**
 * Home section: EVERY unread and EVERY pinned one appear; of the ordinary read ones only the
 * newest `lidosComuns`, so the section does not become the whole history.
 */
export function selectRecadosDaHome<T extends RecadoDaHome>(recados: T[], lidosComuns: number): T[] {
  const ordenados = recados.toSorted(
    (a, b) => pesoNaHome(b) - pesoNaHome(a) || b.publishedAt.getTime() - a.publishedAt.getTime()
  );
  const comuns = new Set(ordenados.filter((r) => !isSempreVisivel(r)).slice(0, lidosComuns));
  return ordenados.filter((r) => isSempreVisivel(r) || comuns.has(r));
}
