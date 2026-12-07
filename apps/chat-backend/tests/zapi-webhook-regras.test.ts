/**
 * Z-API webhook: reading the formats SAC did not handle (reaction,
 * sticker, contact, missed call), discarding messages older than 2 days
 * (`momment` from `zapi/receber.php`) and the webhook token. No server.
 */
import { describe, expect, it } from "bun:test";
import { ZapiProvider } from "@/providers/zapi";
import { IDADE_MAXIMA_DA_MENSAGEM_MS, isMensagemAntiga, isWebhookAutorizado } from "@/webhook/regras";

const zapi = new ZapiProvider({});
const base = { phone: "5567999990000", senderName: "Cliente", fromMe: false, messageId: "ABC" };

describe("parseWebhook: new formats", () => {
  it("reaction becomes an event with the emoji and the reacted message", () => {
    const m = zapi.parseWebhook({ ...base, reaction: { value: "👍", referencedMessage: { messageId: "XYZ" } } });
    expect(m).toMatchObject({ type: "reaction", reaction: { emoji: "👍", externalId: "XYZ" } });
  });

  it("sticker arrives as image", () => {
    const m = zapi.parseWebhook({ ...base, sticker: { stickerUrl: "https://x/s.webp", mimeType: "image/webp" } });
    expect(m).toMatchObject({
      type: "image",
      mediaUrl: "https://x/s.webp",
      mediaMime: "image/webp",
      mediaName: "Figurinha",
    });
  });

  it("shared contact becomes text with name and phones", () => {
    const m = zapi.parseWebhook({ ...base, contact: { displayName: "Maria", phones: ["5567988887777"] } });
    expect(m?.type).toBe("text");
    expect(m?.text).toContain("Maria");
    expect(m?.text).toContain("5567988887777");
  });

  it("missed call becomes a notice", () => {
    const m = zapi.parseWebhook({ ...base, notification: "CALL_MISSED_VOICE" });
    expect(m).toMatchObject({ type: "call_missed", phone: base.phone });
  });

  it("stores the message instant (momment)", () => {
    const m = zapi.parseWebhook({ ...base, momment: 1_700_000_000_000, text: { message: "oi" } });
    expect(m?.momentMs).toBe(1_700_000_000_000);
  });
});

describe("isMensagemAntiga", () => {
  const agora = Date.parse("2026-09-22T12:00:00Z");

  it("discards what is 2 days or older", () => {
    expect(isMensagemAntiga(agora - IDADE_MAXIMA_DA_MENSAGEM_MS, agora)).toBe(true);
    expect(isMensagemAntiga(agora - IDADE_MAXIMA_DA_MENSAGEM_MS + 1000, agora)).toBe(false);
  });

  it("without an instant, accepts", () => {
    expect(isMensagemAntiga(undefined, agora)).toBe(false);
  });
});

describe("isWebhookAutorizado", () => {
  it("workspace without a configured token accepts everything", () => {
    expect(isWebhookAutorizado(null, { header: undefined, query: undefined })).toBe(true);
  });

  it("with a configured token, requires the same value in the header or in the URL", () => {
    expect(isWebhookAutorizado("segredo", { header: "segredo", query: undefined })).toBe(true);
    expect(isWebhookAutorizado("segredo", { header: undefined, query: "segredo" })).toBe(true);
    expect(isWebhookAutorizado("segredo", { header: "outro", query: undefined })).toBe(false);
    expect(isWebhookAutorizado("segredo", { header: undefined, query: undefined })).toBe(false);
  });
});
