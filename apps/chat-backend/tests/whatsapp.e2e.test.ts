/**
 * WhatsApp (Z-API) integration end to end.
 *
 * Simulates the Z-API webhook (client messages) and a fake Z-API server
 * (outbound messages), with a real attendant connected to the WebSocket. Covers:
 *   bot (greeting → name → menu) → queue → routing → service → closure.
 *
 * Prerequisites: chat-backend running (CHAT_URL) pointing to the same
 * DATABASE_URL used here, and at least one user in the Plane `users` table.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  cleanWorkspace,
  configureWorkspace,
  connectAttendant,
  createEntidadeNoEspaco,
  prisma,
  resolveTestAttendant,
  sendWhatsAppText,
  signPlaneToken,
  startFakeZapi,
  uniqueWorkspace,
  waitUntil,
  WEBHOOK_TOKEN,
  type AttendantSocket,
  type FakeZapi,
} from "@tests/helpers/harness";

const workspace = uniqueWorkspace();
const phone = `5567${Math.floor(100000000 + Math.random() * 899999999)}`;
// Isolated phone so the webhook cases (dedup/echo) do not interfere with the
// main conversation state machine.
const otherPhone = `5567${Math.floor(100000000 + Math.random() * 899999999)}`;

let zapi: FakeZapi;
let attendant: AttendantSocket;
let attendantId: string;
let entidadeId: string;

/** Text sent to WhatsApp on any send-text call. */
const sentTexts = () => zapi.calls.filter((c) => c.action === "send-text").map((c) => String(c.body.message ?? ""));

beforeAll(async () => {
  zapi = startFakeZapi();
  await configureWorkspace(workspace, zapi.baseUrl);

  const user = await resolveTestAttendant();
  attendantId = user.id;
  const token = await signPlaneToken(user.id, user.email);
  attendant = await connectAttendant(workspace, token);
  entidadeId = await createEntidadeNoEspaco(workspace);

  // A menu option that puts the client in a queue (no members → falls into the
  // "any connected attendant" fallback).
  const queue = await prisma.queue.create({ data: { workspaceId: workspace, name: "Suporte" } });
  await prisma.botMenuOption.create({
    data: { workspaceId: workspace, order: 0, key: "1", label: "Suporte", action: "queue", queueId: queue.id },
  });
});

afterAll(async () => {
  attendant?.close();
  zapi?.stop();
  await cleanWorkspace(workspace);
});

describe("Z-API webhook → session", () => {
  // First database/Prisma client access in the test process: allow slack.
  test("first message creates contact, session and triggers the bot greeting", async () => {
    await sendWhatsAppText(workspace, phone, "oi");

    const session = await waitUntil(() =>
      prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } })
    );
    expect(session).not.toBeNull();
    expect(session!.channel).toBe("whatsapp");
    expect(session!.protocol).toMatch(/^\d{8}-\d{4}$/);

    const contact = await prisma.contact.findFirst({ where: { workspaceId: workspace, phone } });
    expect(contact).not.toBeNull();

    // The webhook already brings the WhatsApp senderName, so the bot confirms the contact
    // instead of asking the name. Greeting + confirmation go to WhatsApp.
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("Você é Cliente Teste"));
    expect(sentTexts().some((t) => t.includes("Bem-vindo"))).toBe(true);

    const state = await waitUntil(async () => {
      const s = await prisma.chatSession.findUnique({ where: { id: session!.id } });
      return s?.botState === "confirm_contact" ? s : null;
    });
    expect(state).not.toBeNull();
  }, 20000);

  test("duplicate messages (same messageId) are ignored", async () => {
    const body = {
      phone: otherPhone,
      senderName: "Cliente Teste",
      messageId: "DUPLICADA-123",
      fromMe: false,
      text: { message: "mensagem repetida" },
    };
    const res = await fetch(`${process.env.CHAT_URL ?? "http://localhost:8002"}/providers/zapi/webhook/${workspace}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Client-Token": WEBHOOK_TOKEN },
      body: JSON.stringify(body),
    });
    expect(res.ok).toBe(true);
    await fetch(`${process.env.CHAT_URL ?? "http://localhost:8002"}/providers/zapi/webhook/${workspace}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Client-Token": WEBHOOK_TOKEN },
      body: JSON.stringify(body),
    });

    const count = await prisma.chatMessage.count({ where: { externalId: "DUPLICADA-123" } });
    expect(count).toBe(1);
  });

  test("without the webhook token configured in the workspace: 401", async () => {
    const res = await fetch(`${process.env.CHAT_URL ?? "http://localhost:8002"}/providers/zapi/webhook/${workspace}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: otherPhone, fromMe: false, messageId: "SEM-TOKEN-1", text: { message: "oi" } }),
    });
    expect(res.status).toBe(401);
    expect(await prisma.chatMessage.count({ where: { externalId: "SEM-TOKEN-1" } })).toBe(0);
  });

  test("echo of our own messages (fromMe) is ignored", async () => {
    const before = await prisma.chatMessage.count({ where: { session: { workspaceId: workspace } } });
    await fetch(`${process.env.CHAT_URL ?? "http://localhost:8002"}/providers/zapi/webhook/${workspace}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Client-Token": WEBHOOK_TOKEN },
      body: JSON.stringify({ phone: otherPhone, fromMe: true, messageId: "ECO-1", text: { message: "eco" } }),
    });
    const after = await prisma.chatMessage.count({ where: { session: { workspaceId: workspace } } });
    expect(after).toBe(before);
  });
});

describe("bot flow up to the attendant", () => {
  test("rejecting the contact makes the bot ask for the name; the informed name leads to the menu", async () => {
    zapi.reset();
    await sendWhatsAppText(workspace, phone, "não");
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("qual é o seu nome"));

    zapi.reset();
    await sendWhatsAppText(workspace, phone, "Maria da Silva");
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("1) Suporte"));

    const session = await waitUntil(async () => {
      const s = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
      return s?.botState === "menu" ? s : null;
    });
    expect(session).not.toBeNull();
    expect(session!.clientName).toBe("Maria da Silva");
  }, 20000);

  test("menu option queues and routes to the connected attendant", async () => {
    zapi.reset();
    await sendWhatsAppText(workspace, phone, "1");

    const assigned = await waitUntil(async () => {
      const s = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
      return s?.status === "active" ? s : null;
    });
    expect(assigned).not.toBeNull();
    expect(assigned!.assignedAttendantId).toBe(attendantId);

    // The attendant receives the assignment notice via WS.
    const event = await attendant.waitFor((e) => e.type === "session.assigned" && e.session_id === assigned!.id);
    expect(event.session_id).toBe(assigned!.id);

    // Named system event ("<Attendant> started the service.").
    const systemMessage = await waitUntil(() =>
      prisma.chatMessage.findFirst({ where: { sessionId: assigned!.id, sender: "system", type: "event" } })
    );
    expect(systemMessage!.text).toContain("iniciou o atendimento");
  });

  test("the attendant reply is persisted and forwarded to WhatsApp with the name", async () => {
    zapi.reset();
    const session = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
    attendant.send({ type: "agent.open", session_id: session!.id });
    attendant.send({ type: "agent.message", session_id: session!.id, text: "Bom dia, como posso ajudar?" });

    const call = await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("como posso ajudar"));
    expect(call.body.phone).toBe(phone);
    // Prefix "*Name*:\n" so the client knows who is speaking.
    expect(String(call.body.message)).toMatch(/^\*.+\*:\n/);

    const stored = await waitUntil(() =>
      prisma.chatMessage.findFirst({
        where: { sessionId: session!.id, sender: "attendant" },
        orderBy: { createdAt: "desc" },
      })
    );
    expect(stored!.text).toBe("Bom dia, como posso ajudar?");
    expect(stored!.senderUserId).toBe(attendantId);
  });

  test("client message during service does not reactivate the bot", async () => {
    zapi.reset();
    await sendWhatsAppText(workspace, phone, "preciso de ajuda com o relatório");

    const session = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
    const stored = await waitUntil(() =>
      prisma.chatMessage.findFirst({
        where: { sessionId: session!.id, sender: "client", text: "preciso de ajuda com o relatório" },
      })
    );
    expect(stored).not.toBeNull();

    // The bot must not have replied anything (no automatic send).
    await Bun.sleep(500);
    expect(sentTexts()).toHaveLength(0);
  });

  test("received media becomes a message with the correct type", async () => {
    const session = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
    await fetch(`${process.env.CHAT_URL ?? "http://localhost:8002"}/providers/zapi/webhook/${workspace}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Client-Token": WEBHOOK_TOKEN },
      body: JSON.stringify({
        phone,
        senderName: "Maria da Silva",
        messageId: "MEDIA-1",
        fromMe: false,
        image: { imageUrl: "https://exemplo.test/foto.jpg", mimeType: "image/jpeg", caption: "segue o print" },
      }),
    });

    const stored = await waitUntil(() =>
      prisma.chatMessage.findFirst({ where: { sessionId: session!.id, externalId: "MEDIA-1" } })
    );
    expect(stored!.type).toBe("image");
    expect(stored!.text).toBe("segue o print");
    expect(stored!.mediaKey).toBe("ext:https://exemplo.test/foto.jpg");
  });
});

describe("closure", () => {
  test("attendant closes, client receives protocol and the survey is requested", async () => {
    zapi.reset();
    const session = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
    attendant.send({ type: "agent.close", session_id: session!.id, entity_id: entidadeId });

    const closed = await waitUntil(async () => {
      const s = await prisma.chatSession.findUnique({ where: { id: session!.id } });
      return s?.status === "closed" ? s : null;
    });
    expect(closed).not.toBeNull();
    expect(closed!.closedAt).not.toBeNull();

    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes(closed!.protocol));

    // Conversational satisfaction survey on WhatsApp (requested right after closure).
    const surveyed = await waitUntil(async () => {
      const s = await prisma.chatSession.findUnique({ where: { id: session!.id } });
      return s?.ratingState === "awaiting_score" ? s : null;
    });
    expect(surveyed).not.toBeNull();
  }, 20000);

  test("score answered after closure feeds the survey (does not open a new session)", async () => {
    const before = await prisma.chatSession.count({ where: { workspaceId: workspace } });
    await sendWhatsAppText(workspace, phone, "5");

    const rated = await waitUntil(async () => {
      const s = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: phone } });
      return s?.ratingScore === 5 ? s : null;
    });
    expect(rated).not.toBeNull();
    expect(await prisma.chatSession.count({ where: { workspaceId: workspace } })).toBe(before);
  });
});
