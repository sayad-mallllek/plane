/**
 * The notice that reaches the agent OUTSIDE the chat screen.
 *
 * `message.new` only reaches whoever has the conversation open. Since the system
 * keeps the agent presence open all the time, the queue hands conversations to
 * someone on another screen, and that person got nothing: they stayed online, with a
 * customer writing, and no signal at all. This notice is addressed to the conversation
 * agent, and it is what the other screen listens to.
 */
import { describe, expect, it } from "bun:test";
import { avisoDeMensagemDoCliente, nomeDoCliente, resumoDaMensagem } from "@/aviso-do-atendente";

const sessao = {
  id: "s1",
  assignedAttendantId: "u1",
  clientName: "Joana",
  clientPhone: "5567999990000",
  protocol: "20260922-0001",
};

describe("nomeDoCliente", () => {
  it("uses the name when there is one", () => {
    expect(nomeDoCliente(sessao)).toBe("Joana");
  });

  it("falls back to the phone of someone who came in through WhatsApp without a name", () => {
    expect(nomeDoCliente({ ...sessao, clientName: null })).toBe("5567999990000");
  });

  it("without name and phone, calls them Visitor", () => {
    expect(nomeDoCliente({ ...sessao, clientName: null, clientPhone: null })).toBe("Visitor");
  });
});

describe("resumoDaMensagem", () => {
  it("text appears as written", () => {
    expect(resumoDaMensagem({ type: "text", text: "Good morning" })).toBe("Good morning");
  });

  it("an attachment becomes a type label", () => {
    expect(resumoDaMensagem({ type: "image", text: null })).toBe("📷 Image");
    expect(resumoDaMensagem({ type: "audio", text: null })).toBe("🎤 Audio");
    expect(resumoDaMensagem({ type: "video", text: null })).toBe("🎬 Video");
    expect(resumoDaMensagem({ type: "file", text: null })).toBe("📎 File");
  });

  it("unknown type and empty text still say something", () => {
    expect(resumoDaMensagem({ type: "outro", text: null })).toBe("New message");
    expect(resumoDaMensagem({ type: "text", text: "" })).toBe("New message");
  });
});

describe("avisoDeMensagemDoCliente", () => {
  it("addresses the notice to the conversation agent", () => {
    const aviso = avisoDeMensagemDoCliente(sessao, { sender: "client", type: "text", text: "Good morning" });
    expect(aviso).toEqual({
      userId: "u1",
      payload: {
        type: "session.client_message",
        session_id: "s1",
        client_name: "Joana",
        preview: "Good morning",
      },
    });
  });

  it("a conversation with no agent yet notifies nobody", () => {
    expect(
      avisoDeMensagemDoCliente({ ...sessao, assignedAttendantId: null }, { sender: "client", type: "text", text: "Oi" })
    ).toBeNull();
  });

  it("only the customer message becomes a notice", () => {
    for (const sender of ["attendant", "bot", "system"]) {
      expect(avisoDeMensagemDoCliente(sessao, { sender, type: "text", text: "Oi" })).toBeNull();
    }
  });

  it("no notice text carries an em dash", () => {
    const aviso = avisoDeMensagemDoCliente(sessao, { sender: "client", type: "file", text: null });
    expect(aviso?.payload.preview).not.toContain("—");
  });
});
