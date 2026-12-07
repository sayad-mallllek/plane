/**
 * Ticket opened from the chat: the transcript that goes in the description (client
 * text escaped, never raw HTML) and where each conversation file comes from. Pure,
 * no database and no network.
 */
import { describe, expect, it } from "bun:test";
import { buildTranscricaoHtml } from "@modules/chat-chamado/transcricao";
import { buildUrlDoAnexo, buildNomeDoAnexo } from "@modules/chat-chamado/anexos";

const sessao = {
  protocol: "20260922-0001",
  client_name: "Maria <b>",
  client_phone: "5567999990000",
  channel: "whatsapp",
  created_at: new Date("2026-09-22T12:00:00Z"),
};

const msg = (over: Record<string, unknown>) => ({
  sender: "client",
  sender_name: null,
  type: "text",
  text: "Olá",
  media_key: null,
  media_name: null,
  deleted_at: null,
  created_at: new Date("2026-09-22T12:01:00Z"),
  ...over,
});

describe("buildTranscricaoHtml", () => {
  const html = buildTranscricaoHtml(
    sessao,
    [
      msg({ text: "<script>alert(1)</script> não emite" }),
      msg({ sender: "attendant", sender_name: "Ana", text: "Vou verificar." }),
      msg({ sender: "client", type: "image", text: null, media_key: "s/1", media_name: "tela.png" }),
      msg({ sender: "client", text: "apagada", deleted_at: new Date() }),
      msg({ sender: "system", type: "event", text: "Ana iniciou o atendimento." }),
    ],
    "https://plane.local/quality/chat-view/20260922-0001"
  );

  it("header with protocol, client and conversation link", () => {
    expect(html).toContain("20260922-0001");
    expect(html).toContain("Maria &lt;b&gt;");
    expect(html).toContain('href="https://plane.local/quality/chat-view/20260922-0001"');
  });

  it("escapes the text of whoever wrote", () => {
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; não emite");
  });

  it("identifies who spoke and marks file and deleted message", () => {
    expect(html).toContain("Ana");
    expect(html).toContain("File: tela.png");
    expect(html).toContain("(message deleted)");
    expect(html).not.toContain(">deleted<");
  });
});

describe("buildUrlDoAnexo", () => {
  const chat = "http://chat-backend:8002";

  it("a file stored by the chat comes from the chat's /media route", () => {
    expect(buildUrlDoAnexo("sessao/abc", chat)).toBe("http://chat-backend:8002/media/sessao/abc");
  });

  it("a WhatsApp file only over https (the URL came from outside)", () => {
    expect(buildUrlDoAnexo("ext:https://z-api.io/f.jpg", chat)).toBe("https://z-api.io/f.jpg");
    expect(buildUrlDoAnexo("ext:http://10.0.0.1/segredo", chat)).toBeNull();
    expect(buildUrlDoAnexo("ext:file:///etc/passwd", chat)).toBeNull();
  });

  it("without a key or chat address, nothing to fetch", () => {
    expect(buildUrlDoAnexo(null, chat)).toBeNull();
    expect(buildUrlDoAnexo("sessao/abc", "")).toBeNull();
  });
});

describe("buildNomeDoAnexo", () => {
  it("uses the original name or builds one from the type", () => {
    expect(buildNomeDoAnexo({ media_name: "oficio.pdf", type: "file", media_mime: "application/pdf" }, 0)).toBe(
      "oficio.pdf"
    );
    expect(buildNomeDoAnexo({ media_name: null, type: "audio", media_mime: "audio/ogg" }, 2)).toBe("audio-3.ogg");
    expect(buildNomeDoAnexo({ media_name: null, type: "image", media_mime: null }, 0)).toBe("image-1.bin");
  });
});
