// Audit trail (LGPD) for the chat.
//
// The chat shares the Plane Postgres, but the Prisma schema here does not know
// the AuditLog model (it belongs to api-ts). Instead of duplicating the model — and risking the two
// definitions diverging —, we write with direct SQL to the same `audit_logs` table.
//
// Support conversations carry personal data (name, phone, message
// content), so opening/exporting a conversation is access that must be
// recorded. A failure to audit NEVER takes down the support session.

import prisma from "@db";

export const CHAT_AUDIT_ACTIONS = {
  VIEW: "view",
  ASSIGN: "assign",
  CLOSE: "close",
  EXPORT: "export",
  TRANSFER: "assign",
  UPDATE: "update",
  SEND: "send",
} as const;

/**
 * What was audited. Agent visibility is about the person, not the
 * conversation; bulk messaging records the run (or the message, in Status).
 */
export const CHAT_AUDIT_ENTITIES = {
  SESSION: "chat_session",
  ATTENDANT: "chat_attendant",
  DISPARO: "chat_disparo",
} as const;
type ChatAuditEntity = (typeof CHAT_AUDIT_ENTITIES)[keyof typeof CHAT_AUDIT_ENTITIES];

/** The chat workspace is the SLUG; the trail requires the Plane workspace uuid. */
async function resolveWorkspaceId(slug: string): Promise<string | null> {
  try {
    const rows = (await prisma.$queryRaw`
      SELECT id::text AS id FROM workspaces WHERE slug = ${slug} AND deleted_at IS NULL LIMIT 1
    `) as Array<{ id: string }>;
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

function clientIp(headers: any): string | null {
  const get = (key: string) => (typeof headers?.get === "function" ? headers.get(key) : headers?.[key]);
  const forwarded: string | undefined = get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim() || null;
  return get("x-real-ip") ?? null;
}

export async function recordChatAudit(args: {
  workspaceSlug: string;
  /** Id of the audited record: the conversation, the agent (ATTENDANT) or the send (DISPARO). */
  sessionId: string;
  entity?: ChatAuditEntity;
  action: string;
  userId?: string | null;
  headers?: any;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const workspaceId = await resolveWorkspaceId(args.workspaceSlug);
    if (!workspaceId) return; // workspace desconhecido → nada a auditar

    const email = args.userId
      ? ((await prisma.$queryRaw`SELECT email FROM users WHERE id::text = ${args.userId} LIMIT 1`) as Array<{ email: string }>)[0]
          ?.email ?? null
      : null;

    await prisma.$executeRaw`
      INSERT INTO audit_logs (id, created_at, workspace_id, actor_id, actor_email, actor_ip, entity, entity_id, action, changes, metadata)
      VALUES (
        gen_random_uuid(), NOW(), ${workspaceId}::uuid,
        ${args.userId ?? null}::uuid, ${email}, ${clientIp(args.headers)},
        ${args.entity ?? CHAT_AUDIT_ENTITIES.SESSION}, ${args.sessionId}, ${args.action},
        '{}'::jsonb, ${JSON.stringify({ ...args.metadata, origem: "chat" })}::jsonb
      )`;
  } catch (e) {
    console.error("[chat-audit] failed to record event:", e);
  }
}
