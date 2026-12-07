/**
 * Conversion rules for the old chat (SAC) history — see
 * scripts/sac-chat-mapping.ts.
 *
 * These are pure functions: nothing here touches the database, storage or network. It is the contract that the
 * migration (scripts/migrate-sac-chat.ts) must honor across 2 million
 * messages, so each mapping is pinned here.
 */

import { describe, expect, test } from "bun:test";
import {
  externalMediaKey,
  fixMojibake,
  legacyProtocol,
  mapChannel,
  mapClassificacaoDoSac,
  mapMessageType,
  mapSender,
  mapSessionStatus,
  mediaKeyFor,
  mimeForLegacyFile,
  normalizePhone,
  parseClienteInfo,
  parseLegacyAttachment,
  sanitizeLegacyText,
  typeWithMedia,
} from "@scripts/sac-chat-mapping";

describe("author → sender", () => {
  test("0 is the conversation attendant, 1 the client and 2 the automatic message", () => {
    expect(mapSender(0)).toEqual({ sender: "attendant", attendantLegacyId: null });
    expect(mapSender(1)).toEqual({ sender: "client", attendantLegacyId: null });
    expect(mapSender(2)).toEqual({ sender: "bot", attendantLegacyId: null });
  });

  test("ids above 2 are attendants recorded by the old format", () => {
    expect(mapSender(405)).toEqual({ sender: "attendant", attendantLegacyId: 405 });
  });

  test("no author becomes a system message (bot)", () => {
    expect(mapSender(null)).toEqual({ sender: "bot", attendantLegacyId: null });
    expect(mapSender(undefined)).toEqual({ sender: "bot", attendantLegacyId: null });
  });
});

describe("chat_tipo_msg → type", () => {
  test("text, media and special cases", () => {
    expect(mapMessageType(1)).toBe("text");
    expect(mapMessageType(2)).toBe("image");
    expect(mapMessageType(3)).toBe("image"); // sticker
    expect(mapMessageType(4)).toBe("file");
    expect(mapMessageType(5)).toBe("audio");
    expect(mapMessageType(6)).toBe("video");
    expect(mapMessageType(7)).toBe("text"); // contact
  });

  test("null (1.4 million old rows) and unknown fall back to text", () => {
    expect(mapMessageType(null)).toBe("text");
    expect(mapMessageType(99)).toBe("text");
  });

  test("with an attachment, the file mime decides the final type", () => {
    expect(typeWithMedia("text", "image/jpeg")).toBe("image");
    expect(typeWithMedia("text", "audio/ogg")).toBe("audio");
    expect(typeWithMedia("text", "video/mp4")).toBe("video");
    expect(typeWithMedia("text", "application/pdf")).toBe("file");
  });

  test("without mime (external link only) the legacy type is kept", () => {
    expect(typeWithMedia("image", null)).toBe("image");
    expect(typeWithMedia("text", undefined)).toBe("text");
  });
});

describe("chat_atendido → status", () => {
  test("all history enters closed, with the reason preserved", () => {
    expect(mapSessionStatus(2)).toEqual({ status: "closed", closedReason: "finished" });
    expect(mapSessionStatus(3)).toEqual({ status: "closed", closedReason: "finished" });
    expect(mapSessionStatus(4)).toEqual({ status: "closed", closedReason: "abandoned" });
    expect(mapSessionStatus(0)).toEqual({ status: "closed", closedReason: "unfinished" });
    expect(mapSessionStatus(1)).toEqual({ status: "closed", closedReason: "unfinished" });
    expect(mapSessionStatus(5)).toEqual({ status: "closed", closedReason: "unfinished" });
  });

  test("a code outside the legacy table does not break the import", () => {
    expect(mapSessionStatus(99)).toEqual({ status: "closed", closedReason: "unknown" });
    expect(mapSessionStatus(null)).toEqual({ status: "closed", closedReason: "unknown" });
  });
});

describe("channel", () => {
  test("chat_zap = 1 is WhatsApp; the rest is the native widget", () => {
    expect(mapChannel(1)).toBe("whatsapp");
    expect(mapChannel(0)).toBe("native");
    expect(mapChannel(null)).toBe("native");
  });
});

describe("protocol", () => {
  test("reuses the number known to the client with the LEG- prefix", () => {
    expect(legacyProtocol(104804, "6492-2026")).toBe("LEG-6492-2026");
  });

  test("duplicate numbers in the legacy data get the chat_id as tiebreaker", () => {
    expect(legacyProtocol(50123, "2651-2021", true)).toBe("LEG-2651-2021-50123");
  });

  test("without a number, falls back to chat_id — deterministic and unique", () => {
    expect(legacyProtocol(77, null)).toBe("LEG-77");
    expect(legacyProtocol(77, "  ")).toBe("LEG-77");
  });

  test("never collides with the current YYYYMMDD-#### format", () => {
    expect(legacyProtocol(1, "20260803-0001")).not.toMatch(/^\d{8}-\d{4}$/);
  });
});

describe("phone and chat_cliente_info", () => {
  test("normalizes to digits and discards what is not a phone", () => {
    expect(normalizePhone("+55 (67) 99694-7583")).toBe("5567996947583");
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  test("web widget format: phone, name and browser id", () => {
    const info =
      "web|web|web|2026-05-22 15:36:16|Mozilla/5.0 (Windows NT 10.0)|web|67888888888|0|Teste|uuid:cust_6b0eecd7-ab56";
    expect(parseClienteInfo(info)).toEqual({
      phone: "67888888888",
      name: "Teste",
      browserId: "cust_6b0eecd7-ab56",
    });
  });

  test("WhatsApp format: phone and name, without browser id", () => {
    const info = "versao|Firebird|computador|data|navegador|S.O.|5567996947583|ZAP|Carlos Eduardo";
    expect(parseClienteInfo(info)).toEqual({
      phone: "5567996947583",
      name: "Carlos Eduardo",
      browserId: null,
    });
  });

  test("old 2011 format has no client at all", () => {
    expect(parseClienteInfo("2.0.0.0|WI-V2.1.3|FINANSERVER|21/11/2011 08:20:56|msie 7.0|Windows XP")).toEqual({
      phone: null,
      name: null,
      browserId: null,
    });
    expect(parseClienteInfo(null)).toEqual({ phone: null, name: null, browserId: null });
  });
});

describe("legacy text", () => {
  test("converts the HTML recorded by the old chat into plain text", () => {
    expect(sanitizeLegacyText("<b>Contato recebido:</b> Adelino - 556799835766")).toBe(
      "Contato recebido: Adelino - 556799835766"
    );
    expect(sanitizeLegacyText("linha 1<br>linha 2")).toBe("linha 1\nlinha 2");
    // WhatsApp bridge line-break token + CRLF from the old system.
    expect(sanitizeLegacyText("Bem-vindo.|br|\r\nOlá, meu nome é Mauricio")).toBe("Bem-vindo.\nOlá, meu nome é Mauricio");
    expect(sanitizeLegacyText('<img src="https://tempstorage.download/a.webp">')).toBe("");
  });

  test("decodes the accented entities recorded by the old chat", () => {
    expect(sanitizeLegacyText("H&aacute; algo em que eu possa ajudar?")).toBe("Há algo em que eu possa ajudar?");
    expect(sanitizeLegacyText("estamos &agrave; disposi&ccedil;&atilde;o &amp; obrigado")).toBe(
      "estamos à disposição & obrigado"
    );
    expect(sanitizeLegacyText("n&#227;o &#x27;ok&#x27;")).toBe("não 'ok'");
  });

  test("removes the control characters that Postgres rejects", () => {
    expect(sanitizeLegacyText("bom\u0000 dia")).toBe("bom dia");
  });

  test("fixes the doubly encoded UTF-8 of some rows", () => {
    expect(sanitizeLegacyText("Este Ã© o chat nÃºmero 2989-2026")).toBe("Este é o chat número 2989-2026");
    expect(fixMojibake("já está correto")).toBe("já está correto");
  });

  test("discards media embedded as base64 in the message body", () => {
    const embedded = `- <img id=9FCBE8FF src=data:image/jpeg;base64,${"/9j/4AAQSkZJRg".repeat(80)}>`;
    expect(sanitizeLegacyText(embedded)).toBe("");
    expect(sanitizeLegacyText(`Segue a foto <img src="data:image/png;base64,iVBORw0KGgo=">`)).toBe("Segue a foto");
  });

  test("a link with a data URI keeps only the label", () => {
    expect(sanitizeLegacyText('<a href="data:application/pdf;base64,JVBERi0=">Baixar</a>')).toBe("Baixar");
  });

  test("preserves the destination of the intranet file link", () => {
    const html = 'O cliente enviou um arquivo: <a href="../intranet/arquivos_chat/2026/02/ERRO.png">Clique aqui.</a>';
    expect(sanitizeLegacyText(html)).toBe(
      "O cliente enviou um arquivo: Clique aqui. (../intranet/arquivos_chat/2026/02/ERRO.png)"
    );
  });

  test("empty/null become an empty string", () => {
    expect(sanitizeLegacyText(null)).toBe("");
    expect(sanitizeLegacyText("   ")).toBe("");
  });
});

describe("attachments", () => {
  const jpegBase64 = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAY=";

  test("a full data URI yields base64, mime and default name", () => {
    const parsed = parseLegacyAttachment(`data:image/jpeg;base64,${jpegBase64}`, { legacyMessageId: 42 });
    expect(parsed).toEqual({ base64: jpegBase64, mime: "image/jpeg", name: "legado-42.jpg" });
  });

  test("raw base64 uses the legacy tipo_arquivo/nome_arquivo", () => {
    expect(parseLegacyAttachment(jpegBase64, { nome: "foto2.jpg", tipo: "jpg" })).toEqual({
      base64: jpegBase64,
      mime: "image/jpeg",
      name: "foto2.jpg",
    });
  });

  test("generic WhatsApp type uses the extension from the name", () => {
    expect(mimeForLegacyFile("document", "ManualWebServ_v4.pdf")).toBe("application/pdf");
    expect(mimeForLegacyFile("ptt", null)).toBe("audio/ogg");
    expect(mimeForLegacyFile("sticker", null)).toBe("image/webp");
    expect(mimeForLegacyFile(null, "arquivo.desconhecido")).toBe("application/octet-stream");
  });

  test("an empty blob does not become an attachment", () => {
    expect(parseLegacyAttachment(null)).toBeNull();
    expect(parseLegacyAttachment("data:image/jpeg;base64,")).toBeNull();
  });

  test("the storage key is deterministic per session + message", () => {
    const key = mediaKeyFor("11111111-2222-3333-4444-555555555555", 987);
    expect(key).toBe("11111111-2222-3333-4444-555555555555/legacy-987");
    expect(mediaKeyFor("11111111-2222-3333-4444-555555555555", 987)).toBe(key);
  });

  test("media without a blob stores the WhatsApp link in the ext: convention", () => {
    expect(externalMediaKey("https://tempstorage.download/a.jpeg")).toBe("ext:https://tempstorage.download/a.jpeg");
    expect(externalMediaKey("BEGIN:VCARD\nVERSION:3.0")).toBeNull();
    expect(externalMediaKey(null)).toBeNull();
  });
});

describe("closure classification (lifecycle columns)", () => {
  test("service type 1..5 becomes the catalog label; abandonment becomes end_kind", () => {
    expect(mapClassificacaoDoSac(2, "finished")).toEqual({ closeReason: "Dúvida", endKind: "atendente" });
    expect(mapClassificacaoDoSac(5, "abandoned")).toEqual({ closeReason: "Senha", endKind: "abandono" });
  });

  test("no type or incomplete closure: nulls", () => {
    expect(mapClassificacaoDoSac(null, "unfinished")).toEqual({ closeReason: null, endKind: null });
    expect(mapClassificacaoDoSac(9, "unknown")).toEqual({ closeReason: null, endKind: null });
  });
});
