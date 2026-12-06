/**
 * Audit trail (LGPD).
 *
 * LGPD requires that the processing of personal data be traceable: who accessed,
 * what, when and from where. Here we record both WRITES and READS of
 * personal data (opening/viewing a ticket, viewing member data, printing,
 * exporting), because access is also processing.
 *
 * Principles:
 *  - **Never break the request**: a failure to write the log must not take down the
 *    user's operation; errors are only reported to the console.
 *  - **Never store the sensitive data itself**: we keep identifiers and the
 *    field diff, not the personal content (the source remains the record).
 *  - **Asynchronous**: writing does not block the response.
 */

import prisma from "@db";

/** Closed vocabulary of actions — prevents `action` being written in N different ways. */
export const AUDIT_ACTIONS = {
  VIEW: "view",
  LIST: "list",
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  PRINT: "print",
  EXPORT: "export",
  DOWNLOAD: "download",
  COMMENT: "comment",
  STATE_CHANGE: "state_change",
  ASSIGN: "assign",
  CLOSE: "close",
  REOPEN: "reopen",
  LOGIN: "login",
  LOGIN_FAILED: "login_failed",
  LOGOUT: "logout",
  PERMISSION_CHANGE: "permission_change",
  FREEZE: "freeze",
  UNFREEZE: "unfreeze",
  PASSWORD_CHANGE: "password_change",
  PASSWORD_RESET_REQUEST: "password_reset_request",
  // Sending a message outside (bulk messaging from chat, WhatsApp Status).
  SEND: "send",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/** Audited entities (also used to filter the query). */
export const AUDIT_ENTITIES = {
  ISSUE: "issue",
  INTAKE: "intake",
  COMMENT: "comment",
  ATTACHMENT: "attachment",
  PROJECT: "project",
  WORKSPACE: "workspace",
  MEMBER: "member",
  USER: "user",
  ENTITY: "entity",
  // Contacts: third-party personal data (name, email, phone, birth date).
  ENTITY_CONTACT: "entity_contact",
  ENTITY_CONTACT_TYPE: "entity_contact_type",
  TECHNICAL_VISIT: "technical_visit",
  PAGE: "page",
  CYCLE: "cycle",
  MODULE: "module",
  REPORT: "report",
  CHAT_SESSION: "chat_session",
  // Chat bulk messaging (written by chat-backend, src/disparo/).
  CHAT_DISPARO: "chat_disparo",
  AUDIT_LOG: "audit_log",
  // TV panel API key (W18): read credential without login.
  PANEL_KEY: "panel_key",
  OUVIDORIA: "ouvidoria",
  CURRICULO: "curriculo",
  // Anonymous report is NOT here: nothing from the report goes to the trail, so the
  // anonymous one cannot be correlated with who was logged in.
} as const;

export type AuditEntity = (typeof AUDIT_ENTITIES)[keyof typeof AUDIT_ENTITIES];

export type AuditActor = { id?: string | null; email?: string | null } | null | undefined;

export type AuditInput = {
  workspaceId: string;
  entity: string;
  entityId: string;
  action: string;
  actor?: AuditActor;
  /** Applied difference (only field names and short values). */
  changes?: Record<string, unknown>;
  /** Extra context: project, screen origin, reason, quantity printed… */
  metadata?: Record<string, unknown>;
  /** Request headers, to extract IP and user-agent. */
  headers?: Record<string, string | undefined> | Headers;
};

function headerValue(headers: AuditInput["headers"], key: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") return (headers as Headers).get(key) ?? undefined;
  return (headers as Record<string, string | undefined>)[key];
}

/**
 * Real client IP. Behind nginx/proxy the socket is always the proxy's, so the
 * first address of `x-forwarded-for` is what matters.
 */
export function clientIp(headers: AuditInput["headers"]): string | null {
  const forwarded = headerValue(headers, "x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim() || null;
  return headerValue(headers, "x-real-ip") ?? null;
}

/** Truncates long values: the trail keeps WHAT changed, not the whole content. */
function trim(value: unknown, maxLen = 500): unknown {
  if (typeof value !== "string") return value;
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
}

function trimAll(obj: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!obj) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) out[key] = trim(value);
  return out;
}

/**
 * Writes an audit event. Do not `await` it in the request path — the
 * function already swallows its own errors and returns a resolved promise.
 */
export function recordAudit(input: AuditInput): Promise<void> {
  const userAgent = headerValue(input.headers, "user-agent");
  const metadata = trimAll(input.metadata);
  if (userAgent) metadata.user_agent = trim(userAgent, 300);

  return prisma.auditLog
    .create({
      data: {
        workspaceId: input.workspaceId,
        actorId: input.actor?.id ?? null,
        actorEmail: input.actor?.email ?? null,
        actorIp: clientIp(input.headers),
        entity: input.entity,
        entityId: input.entityId,
        action: input.action,
        changes: trimAll(input.changes) as any,
        metadata: metadata as any,
      },
    })
    .then(() => undefined)
    .catch((e) => {
      // Auditing must never take down the user's operation.
      console.error("[audit] failed to record event:", e);
    });
}

/** Sugar for reads (the most common case and the easiest to forget). */
export function recordView(args: Omit<AuditInput, "action" | "changes"> & { changes?: never }): Promise<void> {
  return recordAudit({ ...args, action: AUDIT_ACTIONS.VIEW });
}

/**
 * Lean diff to store in `changes`: only the fields that really changed,
 * in the format `{campo: {de, para}}`.
 */
export function auditDiff(
  before: Record<string, any>,
  after: Record<string, any>,
  fields: string[]
): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const field of fields) {
    const from = before?.[field];
    const to = after?.[field];
    if (from === to) continue;
    if (from instanceof Date && to instanceof Date && from.getTime() === to.getTime()) continue;
    changes[field] = { de: trim(from), para: trim(to) };
  }
  return changes;
}

/**
 * @param registro human-readable description of what was audited (see
 * `@modules/audit/registro`): without it the screen would only have the uuid.
 */
export function serializeAuditLog(log: any, registro: unknown = null) {
  return {
    registro,
    id: log.id,
    workspace_id: log.workspaceId,
    actor_id: log.actorId ?? null,
    actor_email: log.actorEmail ?? null,
    actor_ip: log.actorIp ?? null,
    entity: log.entity,
    entity_id: log.entityId,
    action: log.action,
    changes: log.changes ?? {},
    metadata: log.metadata ?? {},
    created_at: log.createdAt,
  };
}
