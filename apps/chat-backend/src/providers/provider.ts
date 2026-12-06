// WhatsApp provider abstraction. Start with Z-API; the chat core only depends on
// this interface, so swapping to Meta Cloud API later is a new implementation.

import prisma from "@db";

export type InboundMessage = {
  externalId?: string;
  phone: string;
  senderName?: string;
  /** `reaction` and `call_missed` do not become an ordinary message: see src/webhook/zapi.ts. */
  type: "text" | "image" | "video" | "audio" | "file" | "reaction" | "call_missed";
  text?: string;
  mediaUrl?: string;
  mediaMime?: string;
  mediaName?: string;
  /** Customer reaction to a message (provider id of the message reacted to). */
  reaction?: { emoji: string; externalId: string | null };
  /** Instant of the message on WhatsApp (ms). Used to discard what is old. */
  momentMs?: number;
  /** WhatsApp profile photo (temporary CDN link). See src/atendente/foto.ts. */
  photoUrl?: string;
};

/** Edit/removal made by the CUSTOMER and notified by the provider. */
export type InboundMutation =
  | { kind: "edit"; phone: string; externalId: string; text: string }
  | { kind: "delete"; phone?: string; externalIds: string[] };

/** Outbound media. `caption` is the caption (image, video and document). */
export type MidiaDeSaida = { url?: string; base64?: string; mime: string; name?: string; type: string; caption?: string };

/** A message stuck in the provider's outbound queue (bulk messaging diagnostics). */
export type ItemDaFilaDeSaida = { id: string | null; telefone: string | null; mensagem: string | null; criadaEm: string | null };

export interface WhatsAppProvider {
  /** Returns the message id at the provider (needed to edit/delete later). */
  sendText(phone: string, text: string): Promise<string | null>;
  sendMedia(phone: string, media: MidiaDeSaida): Promise<string | null>;
  /** Publishes an image to the account's WhatsApp Status. */
  sendImageStatus(image: string): Promise<string | null>;
  /** What the provider has not delivered yet. */
  getFilaDeSaida(): Promise<ItemDaFilaDeSaida[]>;
  /** Edits a message already sent by us (provider id). */
  editText(phone: string, externalId: string, text: string): Promise<void>;
  /** Deletes a message already sent by us (provider id). */
  deleteMessage(phone: string, externalId: string): Promise<void>;
  /** Normalize a provider webhook body to InboundMessage (or null if irrelevant). */
  parseWebhook(body: any): InboundMessage | null;
  /** Detects an edit/removal coming from the customer in the webhook (or null). */
  parseWebhookMutation(body: any): InboundMutation | null;
}

export type ResolvedProvider = { provider: WhatsAppProvider; config: any };

export async function getProvider(workspaceId: string): Promise<ResolvedProvider | null> {
  const config = await prisma.providerConfig.findUnique({ where: { workspaceId } });
  if (!config || !config.isActive) return null;
  if (config.provider === "zapi") {
    const { ZapiProvider } = await import("@/providers/zapi");
    return { provider: new ZapiProvider(config), config };
  }
  return null;
}
