// Editing and removing messages — a single path for agent, customer and for
// notifications coming from WhatsApp.
//
// Rules (validated on the server, not only in the UI):
//  - an agent edits/deletes only their OWN messages (their senderUserId);
//  - a customer edits/deletes only `client` messages of their own session;
//  - only text messages can be edited; any own message can
//    be deleted;
//  - an already deleted message cannot be edited or deleted again;
//  - when the session is a WhatsApp one and we know the message id at the provider,
//    the change is propagated to WhatsApp.

import prisma from "@db";
import { broadcastMessageDelete, broadcastMessageEdit } from "@/messages";
import { getProvider } from "@/providers/provider";

export type Actor =
  | { kind: "attendant"; userId: string }
  | { kind: "client"; sessionId: string }
  | { kind: "provider" }; // notification from WhatsApp itself: it already happened there

export type ActionResult = { ok: true } | { ok: false; reason: string };

const NOT_FOUND: ActionResult = { ok: false, reason: "Message not found." };
const FORBIDDEN: ActionResult = { ok: false, reason: "You can only change your own messages." };
const ALREADY_DELETED: ActionResult = { ok: false, reason: "Message already deleted." };

function canAct(message: { sender: string; senderUserId: string | null; sessionId: string }, actor: Actor): boolean {
  if (actor.kind === "provider") return true;
  if (actor.kind === "attendant") return message.sender === "attendant" && message.senderUserId === actor.userId;
  return message.sender === "client" && message.sessionId === actor.sessionId;
}

async function forwardToWhatsApp(
  message: { sessionId: string; externalId: string | null },
  apply: (provider: Awaited<ReturnType<typeof getProvider>>, phone: string, externalId: string) => Promise<void>
) {
  if (!message.externalId) return;
  const session = await prisma.chatSession.findUnique({ where: { id: message.sessionId } });
  if (!session || session.channel !== "whatsapp" || !session.clientPhone) return;
  try {
    const resolved = await getProvider(session.workspaceId);
    if (resolved) await apply(resolved, session.clientPhone, message.externalId);
  } catch (e) {
    console.error("[message-actions] propagation to WhatsApp failed:", e);
  }
}

export async function editMessage(messageId: string, text: string, actor: Actor): Promise<ActionResult> {
  const existing = await prisma.chatMessage.findUnique({ where: { id: messageId } });
  if (!existing) return NOT_FOUND;
  if (existing.deletedAt) return ALREADY_DELETED;
  if (!canAct(existing, actor)) return FORBIDDEN;
  if (existing.type !== "text") return { ok: false, reason: "Only text messages can be edited." };

  // Preserve the previous version for auditing (visible only to managers).
  const history = Array.isArray(existing.editHistory) ? (existing.editHistory as any[]) : [];
  const updated = await prisma.chatMessage.update({
    where: { id: messageId },
    data: {
      text,
      editedAt: new Date(),
      editHistory: [...history, { text: existing.text ?? "", edited_at: (existing.editedAt ?? existing.createdAt).toISOString() }],
    },
  });

  broadcastMessageEdit(updated.sessionId, updated);
  if (actor.kind !== "provider") {
    await forwardToWhatsApp(updated, (resolved, phone, externalId) =>
      resolved!.provider.editText(phone, externalId, text)
    );
  }
  return { ok: true };
}

export async function deleteMessage(messageId: string, actor: Actor): Promise<ActionResult> {
  const existing = await prisma.chatMessage.findUnique({ where: { id: messageId } });
  if (!existing) return NOT_FOUND;
  if (existing.deletedAt) return ALREADY_DELETED;
  if (!canAct(existing, actor)) return FORBIDDEN;

  const deleted = await prisma.chatMessage.update({ where: { id: messageId }, data: { deletedAt: new Date() } });

  broadcastMessageDelete(deleted.sessionId, deleted);
  if (actor.kind !== "provider") {
    await forwardToWhatsApp(deleted, (resolved, phone, externalId) =>
      resolved!.provider.deleteMessage(phone, externalId)
    );
  }
  return { ok: true };
}

/** Edit/removal announced by the provider: applies locally without sending back to WhatsApp. */
export async function applyProviderMutation(externalId: string, mutation: { text?: string; deleted?: boolean }) {
  const message = await prisma.chatMessage.findFirst({ where: { externalId } });
  if (!message) return;
  if (mutation.deleted) return void (await deleteMessage(message.id, { kind: "provider" }));
  if (typeof mutation.text === "string") await editMessage(message.id, mutation.text, { kind: "provider" });
}
