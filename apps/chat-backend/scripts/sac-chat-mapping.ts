/**
 * Pure mappings from the legacy chat (service desk / MySQL `quality_site_dev`) to the
 * current chat schema (`chat_sessions` / `chat_messages` / `chat_contacts`).
 *
 * Everything here is a pure function with no I/O — the migration script
 * (`scripts/migrate-sac-chat.ts`) only orchestrates. That keeps the
 * conversion rules testable (`tests/migrate-sac-chat.test.ts`).
 */

export type ChatSender = "attendant" | "client" | "bot";
export type ChatMessageType = "text" | "image" | "video" | "audio" | "file";
export type ChatChannel = "whatsapp" | "native";
export type ClosedReason = "finished" | "abandoned" | "unfinished" | "unknown";

/** Prefix of the imported protocols — never collides with the current YYYYMMDD-#### format. */
export const LEGACY_PROTOCOL_PREFIX = "LEG-";

// ── Author → sender ────────────────────────────────────────────────────────────
// chat_mensagens_id_autor: 0 = agent, 1 = client, 2 = automatic message.
// Old records stored the agent own usuarios_id in that column.
const SENDER_BY_AUTOR: Record<number, ChatSender> = { 0: "attendant", 1: "client", 2: "bot" };

export type SenderMapping = { sender: ChatSender; attendantLegacyId: number | null };

export function mapSender(autor: number | null | undefined): SenderMapping {
  const known = SENDER_BY_AUTOR[autor as number];
  if (known) return { sender: known, attendantLegacyId: null };
  // No author: system message from the old chat — comes in as bot.
  if (autor === null || autor === undefined) return { sender: "bot", attendantLegacyId: null };
  return { sender: "attendant", attendantLegacyId: autor };
}

// ── chat_tipo_msg → type ──────────────────────────────────────────────────────
// 1 text, 2 image, 3 sticker, 4 document, 5 audio, 6 video, 7 contact.
const TYPE_BY_TIPO_MSG: Record<number, ChatMessageType> = {
  1: "text",
  2: "image",
  3: "image", // sticker is rendered as an image
  4: "file",
  5: "audio",
  6: "video",
  7: "text", // contact card: the text already carries name + phone
};

export function mapMessageType(tipo: number | null | undefined): ChatMessageType {
  return TYPE_BY_TIPO_MSG[tipo as number] ?? "text";
}

const TYPE_BY_MIME_PREFIX: Record<string, ChatMessageType> = { image: "image", video: "video", audio: "audio" };

/**
 * Many WhatsApp messages have a null `chat_tipo_msg` even when carrying an
 * attachment: what decides the final type is the mime of the file that came along.
 */
export function typeWithMedia(mapped: ChatMessageType, mime: string | null | undefined): ChatMessageType {
  if (!mime) return mapped;
  return TYPE_BY_MIME_PREFIX[mime.split("/")[0]!.toLowerCase()] ?? (mapped === "text" ? "file" : mapped);
}

// ── chat_atendido → status ────────────────────────────────────────────────────
// 0 not started, 1 in service, 2 finished by the service, 3 finished,
// 4 client abandonment, 5 pause. All history comes in closed: these are dead
// conversations, they must not reappear in the service queue/kanban.
const CLOSED_REASON_BY_ATENDIDO: Record<number, ClosedReason> = {
  0: "unfinished",
  1: "unfinished",
  2: "finished",
  3: "finished",
  4: "abandoned",
  5: "unfinished",
};

export type SessionStatusMapping = { status: "closed"; closedReason: ClosedReason };

export function mapSessionStatus(atendido: number | null | undefined): SessionStatusMapping {
  return { status: "closed", closedReason: CLOSED_REASON_BY_ATENDIDO[atendido as number] ?? "unknown" };
}

// ── Closing classification (0013_ciclo_de_vida.sql) ─────────────────────
// `chat_tipo_atendimento` (opEscolhida of popChatAt_fimchatmot.php): the labels
// are those of the default BotConfig.closeReasons catalog (kept in Portuguese, they are stored values), so the by-reason
// report joins the history with whatever is closed from here on.
const MOTIVO_POR_TIPO_DE_ATENDIMENTO: Record<number, string> = {
  1: "Acesso",
  2: "Dúvida",
  3: "Correção",
  4: "Melhoria",
  5: "Senha",
};

// The service desk did not store the abandonment type: "abandono" marks abandonment without a type.
const END_KIND_POR_FIM: Partial<Record<ClosedReason, string>> = { finished: "atendente", abandoned: "abandono" };

export function mapClassificacaoDoSac(
  tipoDeAtendimento: number | null | undefined,
  fim: ClosedReason
): { closeReason: string | null; endKind: string | null } {
  return {
    closeReason: MOTIVO_POR_TIPO_DE_ATENDIMENTO[tipoDeAtendimento as number] ?? null,
    endKind: END_KIND_POR_FIM[fim] ?? null,
  };
}

export function mapChannel(chatZap: number | null | undefined): ChatChannel {
  return Number(chatZap) === 1 ? "whatsapp" : "native";
}

// ── Protocol ─────────────────────────────────────────────────────────────────
/**
 * `chat_numero` is the protocol known to the client ("6492-2026") and is
 * reused, but is NOT unique in the legacy (43 numbers repeat). In the
 * repeated ones — and when there is no number — the chat_id comes in as a tie-breaker, which
 * keeps the protocol deterministic across runs.
 */
export function legacyProtocol(chatId: number, chatNumero: string | null | undefined, duplicated = false): string {
  const numero = (chatNumero ?? "").trim();
  if (!numero) return `${LEGACY_PROTOCOL_PREFIX}${chatId}`;
  if (duplicated) return `${LEGACY_PROTOCOL_PREFIX}${numero}-${chatId}`;
  return `${LEGACY_PROTOCOL_PREFIX}${numero}`;
}

// ── Phone / client ────────────────────────────────────────────────────────
export function normalizePhone(raw: string | null | undefined): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

export type ClienteInfo = { phone: string | null; name: string | null; browserId: string | null };

/**
 * `chat_cliente_info` is a line separated by "|". Two formats coexist:
 *   old     → version|database|computer|date|browser|OS
 *   current → ...|phone|ZAP or 0|name|uuid:cust_<browserId>
 */
export function parseClienteInfo(info: string | null | undefined): ClienteInfo {
  const parts = String(info ?? "").split("|");
  const uuidPart = parts.find((p) => p.startsWith("uuid:"));
  return {
    phone: normalizePhone(parts[6]),
    name: cleanName(parts[8]),
    browserId: uuidPart ? uuidPart.slice("uuid:".length) || null : null,
  };
}

function cleanName(raw: string | undefined): string | null {
  const name = String(raw ?? "").trim();
  if (!name || name === "0" || name.toLowerCase() === "web") return null;
  return name.slice(0, 120);
}

// ── Text ─────────────────────────────────────────────────────────────────────

// Names of the HTML entities from U+00A0 to U+00FF, in order — they cover all the
// Portuguese accented characters, which the old chat stored as &aacute;, &ccedil;…
const LATIN1_ENTITY_NAMES =
  ("nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute " +
    "micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring " +
    "AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml " +
    "times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil " +
    "egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash " +
    "ugrave uacute ucirc uuml yacute thorn yuml").split(" ");

const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
LATIN1_ENTITY_NAMES.forEach((name, index) => {
  HTML_ENTITIES[name] = String.fromCharCode(0xa0 + index);
});

const MAX_TEXT_LENGTH = 20000;

// UTF-8 stored in a latin1 column and reconverted to UTF-8 by the server:
// "número" arrives as "nÃºmero". Only some of the rows have the problem, so the
// fix is decided row by row.
const MOJIBAKE = /[\u00C3\u00C2][\u0080-\u00BF]/;

/** Reinterprets the text as latin1 bytes when it is double-encoded UTF-8. */
export function fixMojibake(text: string): string {
  if (!MOJIBAKE.test(text)) return text;
  // Something outside latin1 → the row is a mix; reinterpreting would corrupt it.
  if (/[^\u0000-\u00FF]/.test(text)) return text;
  try {
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return text;
  }
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] !== "#") return HTML_ENTITIES[body] ?? HTML_ENTITIES[body.toLowerCase()] ?? match;
    const code = body[1]?.toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/** Message left with only punctuation after removing the HTML. */
const ONLY_PUNCTUATION = /^[\s\-–—:.;|]*$/;

/** Media tags: the legacy embedded the whole file in base64 inside them. */
const MEDIA_TAG = /<(img|video|audio|source|embed|iframe)\b[^>]*>/gi;
const INLINE_BASE64 = /data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g;

/**
 * The old chat stored HTML in the message body: bold, breaks, links to
 * intranet files and — the dangerous case — `<img src="data:image/jpeg;base64,…">`
 * with the whole photo embedded (the same file that already goes to storage). The
 * current chat renders plain text: fixes the encoding, preserves the link targets,
 * discards the embedded media, strips tags, decodes entities and removes the control
 * characters that Postgres rejects.
 */
export function sanitizeLegacyText(raw: string | null | undefined): string {
  if (!raw) return "";
  const text = decodeEntities(
    fixMojibake(String(raw))
      .replace(MEDIA_TAG, "")
      .replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) =>
        !href || href.startsWith("data:") ? label : `${label} (${href})`
      )
      // The break came as <br> (web) or as the "|br|" token (WhatsApp
      // bridge), almost always accompanied by the CRLF and the HTML indentation.
      .replace(/\s*(<br\s*\/?>|\|br\|)\s*/gi, "\n")
      .replace(/<\/(p|div|li|tr)>/gi, "\n")
      .replace(/<[^>]{0,400}>/g, "")
      .replace(INLINE_BASE64, "")
  )
    .replace(/\u00A0/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\uD800-\uDFFF]/g, "?")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (ONLY_PUNCTUATION.test(text)) return "";
  return text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text;
}

// ── Attachments ────────────────────────────────────────────────────────────────────
const MIME_BY_LEGACY_TYPE: Record<string, string> = {
  image: "image/jpeg",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  sticker: "image/webp",
  audio: "audio/ogg",
  ptt: "audio/ogg",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  video: "video/mp4",
  mp4: "video/mp4",
  document: "application/octet-stream",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  zip: "application/zip",
  rar: "application/vnd.rar",
  txt: "text/plain",
  html: "text/html",
};

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "video/mp4": "mp4",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "text/html": "html",
  "text/plain": "txt",
};

/** Derives the mime from `tipo_arquivo` and, when generic, from the extension of the name. */
export function mimeForLegacyFile(tipo: string | null | undefined, nome: string | null | undefined): string {
  const byName = MIME_BY_LEGACY_TYPE[extensionOf(nome) ?? ""];
  const byType = MIME_BY_LEGACY_TYPE[String(tipo ?? "").toLowerCase().trim()];
  if (byType && byType !== "application/octet-stream") return byType;
  return byName ?? byType ?? "application/octet-stream";
}

function extensionOf(nome: string | null | undefined): string | null {
  const parts = String(nome ?? "").toLowerCase().split(".");
  return parts.length > 1 ? (parts.pop() ?? null) : null;
}

export type LegacyAttachment = { base64: string; mime: string; name: string };

/**
 * `chat_mensagens_arq_zap.chat_arquivo` holds the whole file: almost always
 * as a data URI (`data:image/jpeg;base64,...`), sometimes just raw base64 — in that
 * case the mime comes from `tipo_arquivo`/`nome_arquivo`.
 */
export function parseLegacyAttachment(
  raw: string | null | undefined,
  file: { nome?: string | null; tipo?: string | null; legacyMessageId?: number | string | null } = {}
): LegacyAttachment | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;

  const match = /^data:([^;,]+)?(;[^,]*)?,(.*)$/s.exec(value);
  const base64 = (match ? match[3] : value).replace(/\s/g, "");
  if (!base64) return null;

  const mime = match?.[1]?.trim() || mimeForLegacyFile(file.tipo, file.nome);
  const name = (file.nome ?? "").trim() || defaultFileName(mime, file.legacyMessageId ?? "arquivo");
  return { base64, mime, name };
}

function defaultFileName(mime: string, id: number | string): string {
  return `legado-${id}.${EXTENSION_BY_MIME[mime] ?? "bin"}`;
}

/**
 * Deterministic key in storage: re-running the migration overwrites the same
 * object instead of leaving orphans. Mirrors the `<sessionId>/<file>` layout used
 * by the service upload.
 */
export function mediaKeyFor(sessionId: string, legacyMessageId: number): string {
  return `${sessionId}/legacy-${legacyMessageId}`;
}

/**
 * Media with no blob in the database but with a WhatsApp link: stores the external URL in the
 * same convention already used by the webhook (`ext:<url>`).
 */
export function externalMediaKey(link: string | null | undefined): string | null {
  const url = String(link ?? "").trim();
  return /^https?:\/\//i.test(url) ? `ext:${url}` : null;
}
