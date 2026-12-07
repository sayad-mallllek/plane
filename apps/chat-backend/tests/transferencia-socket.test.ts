/**
 * Whoever stopped seeing a conversation (transferred without `chat.ver_todas`) is
 * disconnected from it on the socket: without that, the previous attendant kept receiving the
 * messages and events ("Ticket opened…") of someone else's conversation.
 * Pure: the hub is the in-memory registry.
 */
import { afterEach, describe, expect, it } from "bun:test";
import { detachUserFromSession, register, sendToSession, unregister } from "@/ws/hub";

const registrados: string[] = [];

function createSocket(userId: string, sessionId: string) {
  const recebidos: unknown[] = [];
  const id = crypto.randomUUID();
  register({
    id,
    kind: "attendant",
    workspaceId: `ws-${crypto.randomUUID()}`,
    sessionId,
    userId,
    // Presence goes to the whole workspace; here only what belongs to the conversation matters.
    send: (data) => (data as { type?: string }).type !== "presence" && recebidos.push(data),
    alive: true,
    lastPongAt: Date.now(),
  });
  registrados.push(id);
  return recebidos;
}

afterEach(() => registrados.splice(0).forEach(unregister));

describe("detachUserFromSession", () => {
  it("the detached attendant no longer receives the conversation events; the new owner does", () => {
    const sessao = crypto.randomUUID();
    const doAnterior = createSocket("anterior", sessao);
    const doOutraAba = createSocket("anterior", sessao);
    const doNovo = createSocket("novo", sessao);

    detachUserFromSession("anterior", sessao);
    sendToSession(sessao, { type: "message.new" });

    expect(doAnterior).toEqual([]);
    expect(doOutraAba).toEqual([]);
    expect(doNovo).toEqual([{ type: "message.new" }]);
  });

  it("does not touch the same person's socket open in another conversation", () => {
    const outra = crypto.randomUUID();
    const recebidos = createSocket("anterior", outra);

    detachUserFromSession("anterior", crypto.randomUUID());
    sendToSession(outra, { type: "message.new" });

    expect(recebidos).toEqual([{ type: "message.new" }]);
  });
});
