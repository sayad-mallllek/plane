/**
 * Agent presence rules, without a browser.
 *
 * The connection itself depends on WebSocket, ticket and timer. What decides
 * WHEN to connect, HOW LONG to wait to retry and WHETHER the notice appears is
 * a pure decision, and that is what this file locks down.
 */
import { describe, expect, it } from "bun:test";
import {
  RECONEXAO,
  avisoDoEvento,
  delayDaReconexao,
  isTelaDoChat,
  shouldConnectPresenca,
} from "@/components/chat/regras-de-presenca";

describe("shouldConnectPresenca", () => {
  const base = { slug: "quality", chatHabilitado: true, podeAtender: true };

  it("connects whoever can serve in a workspace with chat on", () => {
    expect(shouldConnectPresenca(base)).toBe(true);
  });

  it("does not connect before knowing which workspace the person is in", () => {
    expect(shouldConnectPresenca({ ...base, slug: undefined })).toBe(false);
    expect(shouldConnectPresenca({ ...base, slug: "" })).toBe(false);
  });

  it("does not connect when chat is off in the workspace", () => {
    expect(shouldConnectPresenca({ ...base, chatHabilitado: false })).toBe(false);
  });

  it("does not connect whoever does not serve: would be online without being able to reply", () => {
    expect(shouldConnectPresenca({ ...base, podeAtender: false })).toBe(false);
  });
});

describe("delayDaReconexao", () => {
  it("the first attempt waits the minimum", () => {
    expect(delayDaReconexao(1)).toBe(RECONEXAO.inicialMs);
  });

  it("doubles on each attempt", () => {
    expect(delayDaReconexao(2)).toBe(RECONEXAO.inicialMs * 2);
    expect(delayDaReconexao(3)).toBe(RECONEXAO.inicialMs * 4);
    expect(delayDaReconexao(4)).toBe(RECONEXAO.inicialMs * 8);
  });

  it("stops growing at the ceiling: with the server back, nobody waits minutes", () => {
    expect(delayDaReconexao(20)).toBe(RECONEXAO.tetoMs);
    expect(delayDaReconexao(200)).toBe(RECONEXAO.tetoMs);
  });

  it("treats zero or negative attempt as the first", () => {
    expect(delayDaReconexao(0)).toBe(RECONEXAO.inicialMs);
    expect(delayDaReconexao(-3)).toBe(RECONEXAO.inicialMs);
  });
});

describe("isTelaDoChat", () => {
  it("recognizes the workspace agent screen", () => {
    expect(isTelaDoChat("/quality/chat/", "quality")).toBe(true);
    expect(isTelaDoChat("/quality/chat", "quality")).toBe(true);
  });

  it("the read-only transcript is not the agent screen", () => {
    expect(isTelaDoChat("/quality/chat-view/20260922-0001", "quality")).toBe(false);
  });

  it("another workspace's chat does not count", () => {
    expect(isTelaDoChat("/outra/chat/", "quality")).toBe(false);
  });

  it("any other screen is not the chat", () => {
    expect(isTelaDoChat("/quality/projects/", "quality")).toBe(false);
    expect(isTelaDoChat(null, "quality")).toBe(false);
  });
});

describe("avisoDoEvento", () => {
  const fora = { naTelaDoChat: false };

  it("notifies when a conversation is assigned to the person", () => {
    const aviso = avisoDoEvento({ type: "session.assigned", session_id: "s1", client_name: "Joana" }, fora);
    expect(aviso?.titulo).toBe("New service from Joana.");
    expect(aviso?.corpo).toBe("Open the chat to reply.");
  });

  it("notifies when a conversation is transferred to the person", () => {
    const aviso = avisoDoEvento({ type: "session.transferred", session_id: "s1", client_name: "Joana" }, fora);
    expect(aviso?.titulo).toBe("Service from Joana transferred to you.");
  });

  it("notifies the customer's new message and shows the start of it", () => {
    const aviso = avisoDoEvento(
      { type: "session.client_message", session_id: "s1", client_name: "Joana", preview: "Bom dia" },
      fora
    );
    expect(aviso?.titulo).toBe("New message from Joana.");
    expect(aviso?.corpo).toBe("Bom dia");
  });

  it("without a name, calls them Visitor", () => {
    const aviso = avisoDoEvento({ type: "session.assigned", session_id: "s1" }, fora);
    expect(aviso?.titulo).toBe("New service from Visitor.");
  });

  it("does not notify whoever is already on the chat screen: the screen itself handles it", () => {
    expect(avisoDoEvento({ type: "session.assigned", session_id: "s1" }, { naTelaDoChat: true })).toBeNull();
  });

  it("event without its own notice does not become a toast", () => {
    for (const type of ["ping", "presence", "session.activity", "message.new", "ready"]) {
      expect(avisoDoEvento({ type, session_id: "s1" }, fora)).toBeNull();
    }
  });

  it("the key separates one notice from another, so the same one is not stacked three times", () => {
    const um = avisoDoEvento({ type: "session.assigned", session_id: "s1" }, fora);
    const outro = avisoDoEvento({ type: "session.assigned", session_id: "s2" }, fora);
    expect(um?.chave).not.toBe(outro?.chave);
    expect(um?.chave).toBe("session.assigned:s1");
  });

  it("no notice text contains an em dash", () => {
    const eventos = ["session.assigned", "session.transferred", "session.client_message"];
    for (const type of eventos) {
      const aviso = avisoDoEvento({ type, session_id: "s1", client_name: "Joana", preview: "Oi" }, fora);
      expect(`${aviso?.titulo} ${aviso?.corpo}`).not.toContain("—");
    }
  });
});
