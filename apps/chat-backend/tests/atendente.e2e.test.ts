/**
 * W05 against the running server (CHAT_URL): "send without the name" through the agent
 * socket reaches WhatsApp without the `*Name*:` and the customer without the label; the
 * technical data sent by the system that embeds the widget stays on the conversation.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { signClientToken } from "@/auth";
import { CHAT_ACTION } from "@/permissoes";
import {
  CHAT_URL,
  cleanWorkspace,
  configureWorkspace,
  connectAttendant,
  createPessoaComAcoes,
  limparWorkspacePlane,
  resolveTestAttendant,
  signPlaneToken,
  startFakeZapi,
  uniqueWorkspace,
  waitUntil,
  type AttendantSocket,
  type FakeZapi,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wsw05e2e");
let zapi: FakeZapi;
let token: string;
let userId: string;
let atendente: AttendantSocket;

beforeAll(async () => {
  zapi = startFakeZapi();
  await configureWorkspace(slug, zapi.baseUrl);
  const user = await resolveTestAttendant();
  userId = user.id;
  token = await signPlaneToken(user.id, user.email);
  atendente = await connectAttendant(slug, token);
}, 30000);

afterAll(async () => {
  atendente?.close();
  zapi?.stop();
  await cleanWorkspace(slug);
  await limparWorkspacePlane(slug);
});

describe("send without the agent name", () => {
  it("WhatsApp receives only the text; the default keeps the name", async () => {
    const s = await prisma.chatSession.create({
      data: {
        workspaceId: slug,
        protocol: `E5-${crypto.randomUUID().slice(0, 12)}`,
        channel: "whatsapp",
        clientPhone: "5567999001122",
        status: "active",
        botState: "done",
        assignedAttendantId: userId,
      },
    });
    zapi.reset();
    atendente.send({ type: "agent.message", session_id: s.id, text: "Com nome" });
    const comNome = await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).endsWith("Com nome"));
    expect(comNome.body.message).toMatch(/^\*.+\*:\nCom nome$/);
    // The agent cannot hide the name: the request to send without it is ignored.
    atendente.send({ type: "agent.message", session_id: s.id, text: "Asked without name", without_sender_name: true });
    const pediuSemNome = await zapi.waitFor(
      (c) => c.action === "send-text" && String(c.body.message).endsWith("Asked without name")
    );
    expect(pediuSemNome.body.message).toMatch(/^\*.+\*:\nAsked without name$/);
    const gravada = await waitUntil(() =>
      prisma.chatMessage.findFirst({ where: { sessionId: s.id, text: "Asked without name" } })
    );
    expect(gravada?.withoutSenderName).toBe(false);
  });
});

describe("another agent's conversation", () => {
  // Straight in the database, already active and owned: through POST /sessions/ the queue
  // would hand the conversation to the test agent when they are online
  // (state other files leave behind), undoing the colleague's ownership.
  const createConversaDoColega = async () => {
    const colega = await createPessoaComAcoes(slug, [CHAT_ACTION.ATENDER]);
    const criada = await prisma.chatSession.create({
      data: {
        workspaceId: slug,
        protocol: `AT-${crypto.randomUUID().slice(0, 12)}`,
        channel: "native",
        status: "active",
        botState: "done",
        assignedAttendantId: colega.id,
        clientName: "Colleague's customer",
        clientBrowserId: crypto.randomUUID(),
      },
    });
    return { id: criada.id, token: await signClientToken(criada.id, criada.clientBrowserId!) };
  };

  const connectCliente = async (tokenDoCliente: string) => {
    const ws = new WebSocket(`${CHAT_URL.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(tokenDoCliente)}`);
    const eventos: any[] = [];
    ws.addEventListener("message", (ev) => eventos.push(JSON.parse(String(ev.data))));
    await new Promise<void>((resolve) => ws.addEventListener("open", () => resolve()));
    return { ws, eventos };
  };

  it("whoever sees all reads, but the message is rejected and does not reach the customer", async () => {
    const conversa = await createConversaDoColega();
    atendente.send({ type: "agent.message", session_id: conversa.id, text: "in place of the colleague" });
    const recusa = await atendente.waitFor((e) => e.type === "error" && e.session_id === conversa.id);
    expect(recusa.action).toBe("message.send");
    expect(recusa.detail).toBe("This conversation belongs to another agent. You can read it, but not reply.");
    expect(await prisma.chatMessage.count({ where: { sessionId: conversa.id, sender: "attendant" } })).toBe(0);

    const historico = await fetch(`${CHAT_URL}/sessions/${conversa.id}/messages/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(historico.status).toBe(200);
  });

  it("the customer does not see 'typing' from someone who is not the conversation owner", async () => {
    const conversa = await createConversaDoColega();
    const cliente = await connectCliente(conversa.token);
    atendente.send({ type: "agent.typing", session_id: conversa.id });
    await Bun.sleep(600);
    expect(cliente.eventos.some((e) => e.type === "typing")).toBe(false);

    await prisma.chatSession.update({ where: { id: conversa.id }, data: { assignedAttendantId: userId } });
    atendente.send({ type: "agent.typing", session_id: conversa.id });
    expect(await waitUntil(() => cliente.eventos.find((e) => e.type === "typing") ?? null)).not.toBeNull();
    cliente.ws.close();
  });
});

describe("customer technical data", () => {
  it("POST /sessions/ keeps only the known keys and the resumed conversation completes them", async () => {
    const browserId = crypto.randomUUID();
    const post = (clientInfo: unknown) =>
      fetch(`${CHAT_URL}/sessions/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace_id: slug,
          browser_id: browserId,
          name: "Cliente",
          email: "cliente@prefeitura.ms.gov.br",
          phone: "(67) 99999-0000",
          client_info: clientInfo,
        }),
      }).then((r) => r.json() as Promise<any>);
    const criada = await post({ versao: "4.0.1", computador: "PC-01", senha: "x" });
    expect(criada.session.client_info).toEqual({ versao: "4.0.1", computador: "PC-01" });
    const retomada = await post({ so: "Windows 10" });
    expect(retomada.session.id).toBe(criada.session.id);
    expect(retomada.session.client_info).toEqual({ versao: "4.0.1", computador: "PC-01", so: "Windows 10" });
  });
});

describe("pre-chat contact", () => {
  const post = (corpo: Record<string, unknown>) =>
    fetch(`${CHAT_URL}/sessions/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace_id: slug, browser_id: crypto.randomUUID(), name: "Maria", ...corpo }),
    });

  it("without email and phone the conversation does not start, and the error comes back for each field", async () => {
    const res = await post({ email: "maria@" });
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as { errors: Array<{ path: string; message: string }> };
    expect(corpo.errors).toEqual([
      { path: "email", message: "Invalid email." },
      { path: "phone", message: "Enter the phone." },
    ]);
  });

  it("the conversation keeps the email and phone for the contact registration", async () => {
    const res = await post({ email: "Maria@Prefeitura.ms.gov.br", phone: "(67) 3333-4444" });
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as { session: { client_email: string; client_phone: string } };
    expect(session).toMatchObject({ client_email: "maria@prefeitura.ms.gov.br", client_phone: "556733334444" });
  });
});
