/**
 * History of the old chat (service desk / MySQL) → current chat (chat_sessions, chat_messages,
 * chat_contacts) in the Plane Postgres.
 *
 *   chat                    → ChatSession   (protocol LEG-…, always closed)
 *   chat_mensagens          → ChatMessage   (author 0/1/2 → attendant/client/bot)
 *   chat_contato            → Contact       (deduplicated by phone)
 *   chat_mensagens_arq_zap  → media in storage (data URI base64 → saveMedia)
 *
 * Idempotent: `chat_sessions.legacy_id` / `chat_messages.legacy_id` (unique,
 * created by prisma/sql/0008_legacy_import.sql) do the deduplication, and each
 * fully imported session is marked in `flow_state.legacy.messagesImported`.
 * Running twice duplicates nothing.
 *
 * Usage:
 *   cd apps/chat-backend
 *   DATABASE_URL=postgresql://... bun run scripts/migrate-sac-chat.ts
 *
 * Options (env):
 *   DRY_RUN=true          - Only counts/logs, writes nothing
 *   BATCH_SIZE=200        - Sessions per batch (cursor by chat_id, no OFFSET)
 *   LIMIT_SESSIONS=0      - Imports at most N sessions (0 = all)
 *   SINCE=YYYY-MM-DD      - Only conversations started from the date on
 *   SKIP_ATTACHMENTS=true - Does not download/generate attachments (message metadata only)
 *   START_AFTER_ID=0      - Resumes from the given chat_id (interrupted run)
 *   WORKSPACE_SLUG=quality
 *   MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASS / MYSQL_DB
 */

import prisma from "@db";
import { saveMedia, mediaExists } from "@/storage";
import {
  externalMediaKey,
  legacyProtocol,
  mapChannel,
  mapClassificacaoDoSac,
  mapMessageType,
  mapSender,
  mapSessionStatus,
  mediaKeyFor,
  normalizePhone,
  parseClienteInfo,
  parseLegacyAttachment,
  sanitizeLegacyText,
  typeWithMedia,
} from "@scripts/sac-chat-mapping";

// ── Config ────────────────────────────────────────────────────────────────────

const MYSQL_CONFIG = {
  host: process.env.MYSQL_HOST ?? "10.1.2.32",
  port: Number(process.env.MYSQL_PORT ?? 3306),
  user: process.env.MYSQL_USER ?? "developer",
  password: process.env.MYSQL_PASS ?? "qualitydev",
  database: process.env.MYSQL_DB ?? "quality_site_dev",
};

const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const DRY_RUN = process.env.DRY_RUN === "true";
// Only rewrites the attachment binaries of already imported messages. Used to
// recover the storage without reprocessing millions of records — it was needed when
// the files were written in a container without a volume and vanished on recreation.
const ATTACHMENTS_ONLY = process.env.ATTACHMENTS_ONLY === "true";
const BATCH_SIZE = Number(process.env.BATCH_SIZE ?? 200);
const LIMIT_SESSIONS = Number(process.env.LIMIT_SESSIONS ?? 0);
const SINCE = process.env.SINCE ?? "";
const SKIP_ATTACHMENTS = process.env.SKIP_ATTACHMENTS === "true";
// Resuming an interrupted run: jumps straight to after this chat_id
// (idempotency already guarantees the rest, this only avoids reprocessing what passed).
const START_AFTER_ID = Number(process.env.START_AFTER_ID ?? 0);
const MESSAGE_INSERT_CHUNK = 1000;

// ── Counters ────────────────────────────────────────────────────────────────

const stats = {
  sessionsRead: 0,
  sessionsCreated: 0,
  sessionsExisting: 0,
  sessionsSkippedDone: 0,
  sessionsSkippedConflict: 0,
  messagesRead: 0,
  messagesCreated: 0,
  messagesDuplicated: 0,
  messagesOrphan: 0,
  contactsCreated: 0,
  contactsReused: 0,
  attachmentsSaved: 0,
  attachmentsBytes: 0,
  attachmentsMissing: 0,
  attachmentsExternalLink: 0,
  attachmentsFailed: 0,
  attendantsResolved: 0,
  attendantsUnresolved: 0,
};

function log(msg: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}
function logWarn(msg: string) {
  console.warn(`⚠️  ${msg}`);
}

function safeDate(v: any): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// ── Types of the legacy rows ──────────────────────────────────────────────────

type LegacyChat = {
  chat_id: number;
  chat_numero: string | null;
  chat_inicio: Date | null;
  chat_fim: Date | null;
  chat_id_entidade: number | null;
  chat_sistemas_id: number | null;
  chat_id_sac: number | null;
  chat_email_cliente: string | null;
  chat_atendido: number;
  chat_zap: number;
  chat_tipo_atendimento: number | null;
  chat_motivo_atendimento: number | null;
  chat_fim_motivo: string | null;
  chat_cliente_info: string | null;
  responsavel_id: number | null;
  protocolo_anterior: string | null;
};

type LegacyMessage = {
  chat_mensagens_id: number;
  chat_mensagens_id_chat: number;
  chat_mensagens_data: Date | null;
  chat_mensagens_id_autor: number | null;
  chat_mensagens_texto: string | null;
  chat_mensagens_nomeautor: string | null;
  chat_mensagens_id_zap: string | null;
  chat_link_zap: string | null;
  chat_tipo_msg: number | null;
};

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  log(`Service desk chat history migration${DRY_RUN ? " (DRY RUN)" : ""}`);
  log(`MySQL: ${MYSQL_CONFIG.database}@${MYSQL_CONFIG.host} → workspace "${WORKSPACE_SLUG}"`);
  if (SINCE) log(`Filter: conversations from ${SINCE}`);
  if (LIMIT_SESSIONS) log(`Limit: ${LIMIT_SESSIONS} sessions`);

  const mysql2 = await import("mysql2/promise");
  const conn = await mysql2.createConnection({ ...MYSQL_CONFIG });
  const query = async <T>(sql: string, params: any[] = []): Promise<T[]> => {
    const [rows] = await conn.query(sql, params);
    return rows as T[];
  };
  log("✅  MySQL connected");

  if (ATTACHMENTS_ONLY) {
    await reimportAttachments(query);
    await conn.end();
    await prisma.$disconnect();
    report();
    return;
  }

  const attendantByLegacyId = await loadAttendants(query);
  const projectBySistemaId = await loadProjects(query);
  const duplicatedProtocols = await loadDuplicatedProtocols(query);
  const attachmentZapIds = SKIP_ATTACHMENTS ? new Set<string>() : await loadAttachmentIndex(query);
  const contactIdByPhone = new Map<string, string>();

  const where = SINCE ? "AND chat_inicio >= ?" : "";
  const sinceParams = SINCE ? [SINCE] : [];
  const [{ total }] = await query<{ total: number }>(
    `SELECT COUNT(*) total FROM chat WHERE 1 = 1 ${where}`,
    sinceParams
  );
  log(`📋  ${total} candidate conversations in the legacy`);

  // Messages whose conversation no longer exists in the legacy: there is no session to
  // anchor them, so they are left out — counted for the report.
  const [{ orphans }] = await query<{ orphans: number }>(
    `SELECT COUNT(*) orphans FROM chat_mensagens m
      LEFT JOIN chat c ON c.chat_id = m.chat_mensagens_id_chat
      WHERE c.chat_id IS NULL`
  );
  stats.messagesOrphan = Number(orphans);

  let cursor = START_AFTER_ID;
  while (true) {
    if (LIMIT_SESSIONS && stats.sessionsRead >= LIMIT_SESSIONS) break;
    const take = LIMIT_SESSIONS ? Math.min(BATCH_SIZE, LIMIT_SESSIONS - stats.sessionsRead) : BATCH_SIZE;

    const chats = await query<LegacyChat>(
      `SELECT chat_id, chat_numero, chat_inicio, chat_fim, chat_id_entidade, chat_sistemas_id,
              chat_id_sac, chat_email_cliente, chat_atendido, chat_zap, chat_tipo_atendimento,
              chat_motivo_atendimento, chat_fim_motivo, chat_cliente_info, responsavel_id, protocolo_anterior
         FROM chat
        WHERE chat_id > ? ${where}
        ORDER BY chat_id
        LIMIT ${take}`,
      [cursor, ...sinceParams]
    );
    if (!chats.length) break;
    cursor = chats[chats.length - 1]!.chat_id;
    stats.sessionsRead += chats.length;

    const sessionByLegacyId = await upsertSessions(chats, {
      query,
      attendantByLegacyId,
      projectBySistemaId,
      duplicatedProtocols,
      contactIdByPhone,
    });
    await importMessages(chats, sessionByLegacyId, { query, attendantByLegacyId, attachmentZapIds });

    log(
      `… ${stats.sessionsRead}/${total} conversations | ${stats.messagesCreated} messages | ` +
        `${stats.attachmentsSaved} attachments | last chat_id ${cursor}`
    );
  }

  await conn.end();
  await prisma.$disconnect();
  report();
}

// ── Re-import of attachments only ────────────────────────────────────────────

/**
 * Walks the already imported messages that point to a local file
 * (`media_key` without the `ext:` prefix) and rewrites the binary from the legacy
 * blob. Idempotent: skips what already exists in storage.
 */
async function reimportAttachments(query: <T>(sql: string, params?: any[]) => Promise<T[]>) {
  const messages = await prisma.chatMessage.findMany({
    where: { legacyId: { not: null }, mediaKey: { not: null }, NOT: { mediaKey: { startsWith: "ext:" } } },
    select: { legacyId: true, mediaKey: true, externalId: true },
  });
  log(`📎  ${messages.length} messages with a local attachment to check`);

  let restored = 0;
  let alreadyThere = 0;
  for (const message of messages) {
    if (!message.mediaKey || !message.externalId) continue;
    if (await mediaExists(message.mediaKey)) {
      alreadyThere++;
      continue;
    }
    const [row] = await query<{ chat_arquivo: string | null; nome_arquivo: string | null; tipo_arquivo: string | null }>(
      `SELECT chat_arquivo, nome_arquivo, tipo_arquivo FROM chat_mensagens_arq_zap WHERE chat_mensagens_id_zap = ? LIMIT 1`,
      [message.externalId]
    );
    const attachment = parseLegacyAttachment(row?.chat_arquivo, {
      nome: row?.nome_arquivo,
      tipo: row?.tipo_arquivo,
      legacyMessageId: Number(message.legacyId),
    });
    if (!attachment) {
      stats.attachmentsMissing++;
      continue;
    }
    const buffer = Buffer.from(attachment.base64, "base64");
    if (!DRY_RUN) await saveMedia(message.mediaKey, buffer);
    stats.attachmentsSaved++;
    stats.attachmentsBytes += buffer.byteLength;
    restored++;
    if (restored % 500 === 0) log(`  … ${restored} attachments rewritten`);
  }
  log(`✅  ${restored} attachments rewritten, ${alreadyThere} were already in storage`);
}

// ── Preloads ─────────────────────────────────────────────────────────

/** usuarios_id (service desk) → user.id (Plane), matched by email. */
async function loadAttendants(query: <T>(sql: string, params?: any[]) => Promise<T[]>): Promise<Map<number, string>> {
  const usuarios = await query<{ usuarios_id: number; usuarios_email: string | null }>(
    `SELECT usuarios_id, usuarios_email FROM usuarios WHERE usuarios_email IS NOT NULL AND usuarios_email <> ''`
  );
  const emailByLegacyId = new Map<number, string>();
  for (const u of usuarios) {
    const email = (u.usuarios_email ?? "").toLowerCase().trim();
    if (email) emailByLegacyId.set(u.usuarios_id, email);
  }

  const emails = [...new Set(emailByLegacyId.values())];
  const planeUsers = emails.length
    ? await prisma.$queryRawUnsafe<{ id: string; email: string }[]>(
        `SELECT id::text, lower(email) email FROM users WHERE lower(email) = ANY($1::text[])`,
        emails
      )
    : [];
  const idByEmail = new Map(planeUsers.map((u) => [u.email, u.id]));

  const map = new Map<number, string>();
  for (const [legacyId, email] of emailByLegacyId) {
    const userId = idByEmail.get(email);
    if (userId) map.set(legacyId, userId);
  }
  log(`👤  ${map.size}/${emailByLegacyId.size} agents matched with Plane users`);
  return map;
}

type ProjectRef = { id: string; identifier: string; name: string };

/** sistemas_id (service desk) → Plane project created by scripts/migrate-sac.ts. */
async function loadProjects(query: <T>(sql: string, params?: any[]) => Promise<T[]>): Promise<Map<number, ProjectRef>> {
  const projects = await prisma.$queryRawUnsafe<{ id: string; identifier: string; name: string; external_id: string }[]>(
    `SELECT id::text, identifier, name, external_id FROM projects
      WHERE external_source = 'sac_migration' AND external_id IS NOT NULL AND deleted_at IS NULL`
  );
  const map = new Map<number, ProjectRef>();
  for (const p of projects) {
    const sistemaId = Number(p.external_id);
    if (Number.isFinite(sistemaId)) map.set(sistemaId, { id: p.id, identifier: p.identifier, name: p.name });
  }
  log(`📁  ${map.size} Plane projects linkable to service desk systems`);
  return map;
}

/** chat_numero values repeated in the legacy — the protocol needs the chat_id as a tie-breaker. */
async function loadDuplicatedProtocols(
  query: <T>(sql: string, params?: any[]) => Promise<T[]>
): Promise<Set<string>> {
  const rows = await query<{ chat_numero: string }>(
    `SELECT chat_numero FROM chat WHERE chat_numero IS NOT NULL AND chat_numero <> ''
      GROUP BY chat_numero HAVING COUNT(*) > 1`
  );
  log(`🔖  ${rows.length} repeated legacy protocols (they get a chat_id suffix)`);
  return new Set(rows.map((r) => r.chat_numero));
}

/** WhatsApp message ids that have an attachment — avoids querying blobs for nothing. */
async function loadAttachmentIndex(query: <T>(sql: string, params?: any[]) => Promise<T[]>): Promise<Set<string>> {
  const rows = await query<{ chat_mensagens_id_zap: string | null }>(
    `SELECT chat_mensagens_id_zap FROM chat_mensagens_arq_zap WHERE chat_mensagens_id_zap IS NOT NULL`
  );
  const ids = new Set(rows.map((r) => r.chat_mensagens_id_zap!).filter(Boolean));
  log(`📎  ${ids.size} attachments available in the legacy`);
  return ids;
}

// ── Sessions + contacts ────────────────────────────────────────────────────────

type SessionDeps = {
  query: <T>(sql: string, params?: any[]) => Promise<T[]>;
  attendantByLegacyId: Map<number, string>;
  projectBySistemaId: Map<number, ProjectRef>;
  duplicatedProtocols: Set<string>;
  contactIdByPhone: Map<string, string>;
};

type SessionRef = { id: string; alreadyImported: boolean };

async function upsertSessions(chats: LegacyChat[], deps: SessionDeps): Promise<Map<number, SessionRef>> {
  const legacyIds = chats.map((c) => c.chat_id);
  const existing = DRY_RUN
    ? []
    : await prisma.chatSession.findMany({
        where: { legacyId: { in: legacyIds } },
        select: { id: true, legacyId: true, flowState: true },
      });

  const refs = new Map<number, SessionRef>();
  for (const s of existing) {
    const imported = Boolean((s.flowState as any)?.legacy?.messagesImported !== undefined);
    refs.set(s.legacyId!, { id: s.id, alreadyImported: imported });
    stats.sessionsExisting++;
    if (imported) stats.sessionsSkippedDone++;
  }

  const contacts = await loadContacts(chats, deps);
  const rows: any[] = [];

  for (const chat of chats) {
    if (refs.has(chat.chat_id)) continue;

    const channel = mapChannel(chat.chat_zap);
    const { status, closedReason } = mapSessionStatus(chat.chat_atendido);
    const info = parseClienteInfo(chat.chat_cliente_info);
    const contact = contacts.get(chat.chat_id) ?? null;
    const phone = contact?.phone ?? info.phone;
    const attendantId = chat.chat_id_sac ? (deps.attendantByLegacyId.get(chat.chat_id_sac) ?? null) : null;
    const project = chat.chat_sistemas_id ? (deps.projectBySistemaId.get(chat.chat_sistemas_id) ?? null) : null;
    const startedAt = safeDate(chat.chat_inicio) ?? new Date(0);

    if (chat.chat_id_sac) stats[attendantId ? "attendantsResolved" : "attendantsUnresolved"]++;

    const id = crypto.randomUUID();
    refs.set(chat.chat_id, { id, alreadyImported: false });
    rows.push({
      id,
      legacyId: chat.chat_id,
      protocol: legacyProtocol(chat.chat_id, chat.chat_numero, deps.duplicatedProtocols.has(chat.chat_numero ?? "")),
      channel,
      workspaceId: WORKSPACE_SLUG,
      contactId: contact?.id ?? null,
      clientBrowserId: info.browserId,
      clientName: contact?.name ?? info.name,
      clientPhone: phone,
      status,
      assignedAttendantId: attendantId,
      projectId: project?.id ?? null,
      projectIdentifier: project?.identifier ?? null,
      projectName: project?.name ?? null,
      // Historical conversation: the bot must never reprocess it.
      botState: "done",
      flowState: { legacy: legacyMetadata(chat, closedReason) },
      // Lifecycle columns: the by-reason report reads from here, not from the JSON.
      ...mapClassificacaoDoSac(chat.chat_tipo_atendimento, closedReason),
      closeNote: sanitizeLegacyText(chat.chat_fim_motivo).slice(0, 500) || null,
      createdAt: startedAt,
      closedAt: safeDate(chat.chat_fim) ?? startedAt,
      closedById: attendantId,
    });
  }

  if (!rows.length || DRY_RUN) {
    stats.sessionsCreated += rows.length;
    return refs;
  }

  const created = await prisma.chatSession.createMany({ data: rows, skipDuplicates: true });
  stats.sessionsCreated += created.count;
  if (created.count !== rows.length) await dropSessionsNotPersisted(rows, refs);
  return refs;
}

/**
 * `skipDuplicates` may discard a session (unexpected repeated protocol).
 * Without this, the next batch would try to insert messages pointing to a session
 * that does not exist and bring down the whole migration with a key violation.
 */
async function dropSessionsNotPersisted(rows: any[], refs: Map<number, SessionRef>) {
  const persisted = await prisma.chatSession.findMany({
    where: { legacyId: { in: rows.map((r) => r.legacyId) } },
    select: { legacyId: true },
  });
  const ok = new Set(persisted.map((s) => s.legacyId));
  for (const row of rows) {
    if (ok.has(row.legacyId)) continue;
    refs.delete(row.legacyId);
    stats.sessionsSkippedConflict++;
    logWarn(`legacy session ${row.legacyId} discarded: protocol "${row.protocol}" already exists`);
  }
}

function legacyMetadata(chat: LegacyChat, closedReason: string) {
  return {
    source: "sac",
    chatId: chat.chat_id,
    protocol: chat.chat_numero,
    previousProtocol: chat.protocolo_anterior,
    entityId: chat.chat_id_entidade,
    systemId: chat.chat_sistemas_id,
    attendantLegacyId: chat.chat_id_sac,
    responsavelLegacyId: chat.responsavel_id,
    clientEmail: chat.chat_email_cliente,
    serviceType: chat.chat_tipo_atendimento,
    serviceReason: chat.chat_motivo_atendimento,
    closedReason,
    closeNote: sanitizeLegacyText(chat.chat_fim_motivo).slice(0, 500) || null,
  };
}

type ContactRef = { id: string | null; name: string | null; phone: string | null };

/**
 * One contact per phone in the workspace (unique [workspaceId, phone]). The phone
 * comes from chat_contato and, failing that, from chat_cliente_info.
 */
async function loadContacts(chats: LegacyChat[], deps: SessionDeps): Promise<Map<number, ContactRef>> {
  const whatsappChats = chats.filter((c) => mapChannel(c.chat_zap) === "whatsapp");
  const result = new Map<number, ContactRef>();
  if (!whatsappChats.length) return result;

  const rows = await deps.query<{ chat_id: number; nome: string | null; whatsapp: string | null }>(
    `SELECT chat_id, nome, whatsapp FROM chat_contato WHERE chat_id IN (${whatsappChats.map(() => "?").join(",")}) ORDER BY id`,
    whatsappChats.map((c) => c.chat_id)
  );
  const legacyByChat = new Map(rows.map((r) => [r.chat_id, r]));

  for (const chat of whatsappChats) {
    const legacy = legacyByChat.get(chat.chat_id);
    const info = parseClienteInfo(chat.chat_cliente_info);
    const phone = normalizePhone(legacy?.whatsapp) ?? info.phone;
    const name = (legacy?.nome ?? "").trim() || info.name;
    if (!phone) {
      result.set(chat.chat_id, { id: null, name, phone: null });
      continue;
    }
    const contactId = await resolveContact(phone, name, deps.contactIdByPhone);
    result.set(chat.chat_id, { id: contactId, name, phone });
  }
  return result;
}

async function resolveContact(phone: string, name: string | null, cache: Map<string, string>): Promise<string | null> {
  const cached = cache.get(phone);
  if (cached) {
    stats.contactsReused++;
    return cached;
  }
  if (DRY_RUN) {
    stats.contactsCreated++;
    cache.set(phone, `dry-${phone}`);
    return null;
  }

  const where = { workspaceId_phone: { workspaceId: WORKSPACE_SLUG, phone } };
  const existing = await prisma.contact.findUnique({ where, select: { id: true } });
  if (existing) {
    cache.set(phone, existing.id);
    stats.contactsReused++;
    return existing.id;
  }
  const contact = await prisma.contact.create({
    data: { workspaceId: WORKSPACE_SLUG, phone, name, extra: { source: "sac" } },
  });
  cache.set(phone, contact.id);
  stats.contactsCreated++;
  return contact.id;
}

// ── Messages + attachments ────────────────────────────────────────────────────────

type MessageDeps = {
  query: <T>(sql: string, params?: any[]) => Promise<T[]>;
  attendantByLegacyId: Map<number, string>;
  attachmentZapIds: Set<string>;
};

async function importMessages(chats: LegacyChat[], sessions: Map<number, SessionRef>, deps: MessageDeps) {
  const pending = chats.filter((c) => !sessions.get(c.chat_id)?.alreadyImported);
  if (!pending.length) return;

  const placeholders = pending.map(() => "?").join(",");
  const messages = await deps.query<LegacyMessage>(
    `SELECT chat_mensagens_id, chat_mensagens_id_chat, chat_mensagens_data, chat_mensagens_id_autor,
            chat_mensagens_texto, chat_mensagens_nomeautor, chat_mensagens_id_zap, chat_link_zap, chat_tipo_msg
       FROM chat_mensagens
      WHERE chat_mensagens_id_chat IN (${placeholders})
      ORDER BY chat_mensagens_id`,
    pending.map((c) => c.chat_id)
  );
  stats.messagesRead += messages.length;

  const attendantByChat = new Map(pending.map((c) => [c.chat_id, c.chat_id_sac]));
  const activity = new Map<number, { client: Date | null; attendant: Date | null; count: number }>();
  const rows: any[] = [];

  for (const msg of messages) {
    const session = sessions.get(msg.chat_mensagens_id_chat);
    if (!session) continue;

    const { sender, attendantLegacyId } = mapSender(msg.chat_mensagens_id_autor);
    const legacyUserId = attendantLegacyId ?? (sender === "attendant" ? attendantByChat.get(msg.chat_mensagens_id_chat) : null);
    const createdAt = safeDate(msg.chat_mensagens_data) ?? new Date(0);
    const media = await resolveMedia(msg, session.id, deps);

    rows.push({
      legacyId: msg.chat_mensagens_id,
      sessionId: session.id,
      sender,
      senderUserId: legacyUserId ? (deps.attendantByLegacyId.get(legacyUserId) ?? null) : null,
      senderName: (msg.chat_mensagens_nomeautor ?? "").trim().slice(0, 255) || null,
      type: typeWithMedia(mapMessageType(msg.chat_tipo_msg), media?.mime),
      text: sanitizeLegacyText(msg.chat_mensagens_texto) || null,
      mediaKey: media?.key ?? null,
      mediaMime: media?.mime ?? null,
      mediaName: media?.name ?? null,
      externalId: (msg.chat_mensagens_id_zap ?? "").trim() || null,
      status: "read",
      createdAt,
    });

    const acc = activity.get(msg.chat_mensagens_id_chat) ?? { client: null, attendant: null, count: 0 };
    acc.count++;
    if (sender === "client") acc.client = createdAt;
    if (sender === "attendant") acc.attendant = createdAt;
    activity.set(msg.chat_mensagens_id_chat, acc);
  }

  await insertMessages(rows);
  await markSessionsImported(pending, sessions, activity);
}

async function insertMessages(rows: any[]) {
  if (DRY_RUN) {
    stats.messagesCreated += rows.length;
    return;
  }
  for (let i = 0; i < rows.length; i += MESSAGE_INSERT_CHUNK) {
    const chunk = rows.slice(i, i + MESSAGE_INSERT_CHUNK);
    const created = await prisma.chatMessage.createMany({ data: chunk, skipDuplicates: true });
    stats.messagesCreated += created.count;
    stats.messagesDuplicated += chunk.length - created.count;
  }
}

/** Marks the session as fully imported — re-runs skip its messages. */
async function markSessionsImported(
  chats: LegacyChat[],
  sessions: Map<number, SessionRef>,
  activity: Map<number, { client: Date | null; attendant: Date | null; count: number }>
) {
  if (DRY_RUN) return;
  for (const chat of chats) {
    const session = sessions.get(chat.chat_id);
    if (!session) continue;
    const acc = activity.get(chat.chat_id) ?? { client: null, attendant: null, count: 0 };
    const { closedReason } = mapSessionStatus(chat.chat_atendido);
    await prisma.chatSession.update({
      where: { id: session.id },
      data: {
        flowState: { legacy: { ...legacyMetadata(chat, closedReason), messagesImported: acc.count } },
        lastClientMessageAt: acc.client,
        lastAttendantMessageAt: acc.attendant,
      },
    });
  }
}

type MediaRef = { key: string; mime: string | null; name: string | null };

/**
 * Message media: the legacy base64 blob goes to the chat storage; without a
 * blob, the WhatsApp link is what is left (`ext:<url>` convention already used by the webhook).
 */
async function resolveMedia(msg: LegacyMessage, sessionId: string, deps: MessageDeps): Promise<MediaRef | null> {
  const zapId = (msg.chat_mensagens_id_zap ?? "").trim();
  const isMedia = mapMessageType(msg.chat_tipo_msg) !== "text";

  if (zapId && deps.attachmentZapIds.has(zapId)) {
    const saved = await saveAttachment(msg, zapId, sessionId, deps);
    if (saved) return saved;
  }
  if (!isMedia) return null;

  const external = externalMediaKey(msg.chat_link_zap);
  if (external) {
    stats.attachmentsExternalLink++;
    return { key: external, mime: null, name: null };
  }
  stats.attachmentsMissing++;
  return null;
}

async function saveAttachment(
  msg: LegacyMessage,
  zapId: string,
  sessionId: string,
  deps: MessageDeps
): Promise<MediaRef | null> {
  try {
    const [row] = await deps.query<{ chat_arquivo: string | null; nome_arquivo: string | null; tipo_arquivo: string | null }>(
      `SELECT chat_arquivo, nome_arquivo, tipo_arquivo FROM chat_mensagens_arq_zap WHERE chat_mensagens_id_zap = ? LIMIT 1`,
      [zapId]
    );
    const attachment = parseLegacyAttachment(row?.chat_arquivo, {
      nome: row?.nome_arquivo,
      tipo: row?.tipo_arquivo,
      legacyMessageId: msg.chat_mensagens_id,
    });
    if (!attachment) {
      stats.attachmentsMissing++;
      return null;
    }

    const key = mediaKeyFor(sessionId, msg.chat_mensagens_id);
    const buffer = Buffer.from(attachment.base64, "base64");
    if (!DRY_RUN) await saveMedia(key, buffer);
    stats.attachmentsSaved++;
    stats.attachmentsBytes += buffer.byteLength;
    return { key, mime: attachment.mime, name: attachment.name };
  } catch (e) {
    stats.attachmentsFailed++;
    logWarn(`attachment ${zapId} (message ${msg.chat_mensagens_id}) failed: ${(e as Error).message}`);
    return null;
  }
}

// ── Report ─────────────────────────────────────────────────────────────────

function report() {
  const mb = (stats.attachmentsBytes / 1024 / 1024).toFixed(1);
  log("\n══════════════════════════════════════════════════");
  log("  Chat migration finished");
  log(`  Conversations read:     ${stats.sessionsRead}`);
  log(`  Sessions created:       ${stats.sessionsCreated}`);
  log(`  Sessions existing:      ${stats.sessionsExisting} (${stats.sessionsSkippedDone} already with imported messages)`);
  log(`  Sessions discarded:     ${stats.sessionsSkippedConflict} (protocol already exists)`);
  log(`  Messages read:          ${stats.messagesRead}`);
  log(`  Messages created:       ${stats.messagesCreated}`);
  log(`  Messages duplicated:    ${stats.messagesDuplicated} (ignored, legacy_id already exists)`);
  log(`  Messages orphaned:      ${stats.messagesOrphan} (the conversation no longer exists in the legacy — out of scope)`);
  log(`  Contacts created:       ${stats.contactsCreated}`);
  log(`  Contacts reused:        ${stats.contactsReused}`);
  log(`  Attachments saved:      ${stats.attachmentsSaved} (${mb} MB)`);
  log(`  Attachments link-only:  ${stats.attachmentsExternalLink} (blob does not exist in the legacy, stored as ext:<url>)`);
  log(`  Attachments no file:    ${stats.attachmentsMissing} (media with no blob and no link)`);
  log(`  Attachments failed:     ${stats.attachmentsFailed}`);
  log(`  Agents resolved:        ${stats.attendantsResolved} (${stats.attendantsUnresolved} with no Plane user)`);
  if (SKIP_ATTACHMENTS) log("  ⚠️  SKIP_ATTACHMENTS=true — no attachment was processed");
  if (DRY_RUN) log("  ⚠️  DRY RUN — nothing was written");
  log("══════════════════════════════════════════════════");
}

main().catch(async (e) => {
  console.error("Migration failed:", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
