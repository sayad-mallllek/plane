/**
 * Z-API webhook route in the process itself (`module.handle`), against the
 * database: webhook token, discard of old messages, reaction, missed call,
 * answer to the inactivity question, resuming the paused conversation and the answer
 * to the satisfaction survey.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { zapiWebhookModule } from "@/webhook/zapi";
import {
  cleanWorkspace,
  configureWorkspace,
  startFakeZapi,
  uniqueWorkspace,
  type FakeZapi,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wshook");
const TOKEN = "token-do-webhook";
let zapi: FakeZapi;

const phone = () => `5567${Math.floor(100000000 + Math.random() * 899999999)}`;
const messageId = () => `MSG${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;

function post(body: Record<string, unknown>, headers: Record<string, string> = { "Client-Token": TOKEN }, query = "") {
  return zapiWebhookModule.handle(
    new Request(`http://chat.local/providers/zapi/webhook/${slug}/${query}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    })
  );
}

const texto = (fone: string, message: string, extra: Record<string, unknown> = {}) => ({
  phone: fone,
  senderName: "Cliente",
  fromMe: false,
  messageId: messageId(),
  text: { message },
  ...extra,
});

async function createAtiva(fone: string, dados: Record<string, unknown> = {}) {
  return prisma.chatSession.create({
    data: {
      workspaceId: slug,
      protocol: `H-${crypto.randomUUID().slice(0, 12)}`,
      channel: "whatsapp",
      clientPhone: fone,
      status: "active",
      botState: "done",
      assignedAttendantId: crypto.randomUUID(),
      lastAttendantMessageAt: new Date(),
      ...dados,
    },
  });
}

const mensagens = (sessionId: string) =>
  prisma.chatMessage.findMany({ where: { sessionId }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  zapi = startFakeZapi();
  await configureWorkspace(slug, zapi.baseUrl);
  await prisma.providerConfig.update({ where: { workspaceId: slug }, data: { webhookToken: TOKEN } });
});

afterAll(async () => {
  zapi?.stop();
  await cleanWorkspace(slug);
});

describe("webhook token", () => {
  it("without the token configured in the workspace: 401 and nothing saved", async () => {
    const fone = phone();
    const res = await post(texto(fone, "oi"), {});
    expect(res.status).toBe(401);
    expect(await prisma.chatSession.count({ where: { workspaceId: slug, clientPhone: fone } })).toBe(0);
  });

  it("wrong token: 401", async () => {
    expect((await post(texto(phone(), "oi"), { "Client-Token": "outro" })).status).toBe(401);
  });

  it("token in the header or in the URL: accepts", async () => {
    expect((await post(texto(phone(), "oi"))).status).toBe(200);
    expect((await post(texto(phone(), "oi"), {}, `?token=${TOKEN}`)).status).toBe(200);
  });
});

describe("messages", () => {
  it("a message older than 2 days is discarded", async () => {
    const fone = phone();
    await post(texto(fone, "bom dia", { momment: Date.now() - 3 * 24 * 60 * 60 * 1000 }));
    expect(await prisma.chatSession.count({ where: { workspaceId: slug, clientPhone: fone } })).toBe(0);
  });

  it("reaction enters the open conversation pointing to the reacted message", async () => {
    const fone = phone();
    const s = await createAtiva(fone);
    const reagida = await prisma.chatMessage.create({
      data: { sessionId: s.id, sender: "attendant", text: "Resolvido?", externalId: "EXT-REAGIDA" },
    });
    await post({
      phone: fone,
      fromMe: false,
      messageId: messageId(),
      reaction: { value: "👍", referencedMessage: { messageId: "EXT-REAGIDA" } },
    });
    const ultima = (await mensagens(s.id)).at(-1)!;
    expect(ultima).toMatchObject({ sender: "client", replyToId: reagida.id });
    expect(ultima.text).toContain("👍");
  });

  it("a missed call becomes a notice in the open conversation", async () => {
    const fone = phone();
    const s = await createAtiva(fone);
    await post({ phone: fone, fromMe: false, notification: "CALL_MISSED_VOICE" });
    const ultima = (await mensagens(s.id)).at(-1)!;
    expect(ultima.sender).toBe("system");
    expect(ultima.text).toContain("ligar");
  });

  it("a reaction and a missed call without an open conversation do not open a new conversation", async () => {
    const fone = phone();
    await post({ phone: fone, fromMe: false, notification: "CALL_MISSED_VIDEO" });
    await post({
      phone: fone,
      fromMe: false,
      messageId: messageId(),
      reaction: { value: "❤️", referencedMessage: { messageId: "X" } },
    });
    expect(await prisma.chatSession.count({ where: { workspaceId: slug, clientPhone: fone } })).toBe(0);
  });

  it("99 to the inactivity question closes by the client", async () => {
    const fone = phone();
    const s = await createAtiva(fone, { idlePromptedAt: new Date() });
    await post(texto(fone, "99"));
    expect(await prisma.chatSession.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({
      status: "closed",
      endKind: "cliente",
    });
  });

  it("a client who writes in the paused conversation resumes it", async () => {
    const fone = phone();
    const s = await createAtiva(fone, { status: "paused", pausedAt: new Date() });
    await post(texto(fone, "voltei"));
    expect(await prisma.chatSession.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({
      status: "active",
      pausedAt: null,
    });
  });
});

describe("answer to the satisfaction survey", () => {
  // The score and the comment only go out to whoever has `chat.ver_avaliacao`. Saved
  // as a client message, they appeared in the history, in `message.new` and in the
  // notice to the attendant who was just rated.
  const createEncerrada = (fone: string, ratingState: string, dados: Record<string, unknown> = {}) =>
    createAtiva(fone, { status: "closed", closedAt: new Date(), ratingState, ...dados });

  const textosDoCliente = async (sessionId: string) =>
    (await mensagens(sessionId)).filter((m) => m.sender === "client").map((m) => m.text);

  it("the score goes to the rating and does not become a conversation message", async () => {
    const fone = phone();
    const s = await createEncerrada(fone, "awaiting_score");
    await post(texto(fone, "5, adorei"));
    expect(await prisma.chatSession.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({
      ratingScore: 5,
      ratingState: "awaiting_comment",
    });
    expect(await textosDoCliente(s.id)).toEqual([]);
  });

  it("the comment goes to the rating and does not become a conversation message", async () => {
    const fone = phone();
    const s = await createEncerrada(fone, "awaiting_comment", { ratingScore: 2 });
    await post(texto(fone, "Demorou demais"));
    expect(await prisma.chatSession.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({
      ratingComment: "Demorou demais",
      ratingState: "done",
    });
    expect(await textosDoCliente(s.id)).toEqual([]);
  });

  it("what is not a score stays in the conversation, and the survey asks for the score again", async () => {
    const fone = phone();
    const s = await createEncerrada(fone, "awaiting_score");
    await post(texto(fone, "obrigado"));
    expect(await textosDoCliente(s.id)).toEqual(["obrigado"]);
    expect((await prisma.chatSession.findUniqueOrThrow({ where: { id: s.id } })).ratingState).toBe("awaiting_score");
  });
});
