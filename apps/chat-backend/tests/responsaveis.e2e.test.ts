/**
 * Owners (Responsáveis) in the service, end to end.
 *
 * Two product promises, and neither can be verified without the database:
 *
 *   1. whoever already has a registration is called by name — the bot asks "Você é
 *      {nome do Responsável}?" instead of the nickname WhatsApp sent;
 *   2. whoever has no registration gets one, recorded in `entity_contacts` at
 *      closure — and not in a parallel record that nobody else reads.
 *
 * Prerequisites: the same as the other e2e tests (chat-backend running
 * pointing to the SAME database), with the api-ts Owners migration already
 * applied — `entity_contacts` belongs to it.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  buscarResponsavel,
  cleanWorkspace,
  configureWorkspace,
  connectAttendant,
  criarEntidade,
  criarResponsavel,
  criarWorkspacePlane,
  limparWorkspacePlane,
  prisma,
  resolveTestAttendant,
  sendWhatsAppText,
  signPlaneToken,
  startFakeZapi,
  uniqueWorkspace,
  waitUntil,
  type AttendantSocket,
  type FakeZapi,
} from "@tests/helpers/harness";

const workspace = uniqueWorkspace("wsresp");
/** Registered exactly as WhatsApp delivers (55 + area code + 9 digits). */
const telefoneCadastrado = "5567988810001";
/** Registered WITHOUT the ninth digit; WhatsApp will arrive with it. */
const telefoneSemNono = "556733320002";
const telefoneComNono = "5567933320002";
/** Nobody knows this number: it is the one that becomes a registration at closure. */
const telefoneDesconhecido = "5567988810003";
const telefoneDesconhecido2 = "5567988810004";

let zapi: FakeZapi;
let atendente: AttendantSocket;
let workspaceId: string;
let entidadeId: string;
let responsavelId: string;

/** Leaves the conversation in service (attendant assigned), ready to close. */
async function abrirAtendimento(telefone: string): Promise<string> {
  await sendWhatsAppText(workspace, telefone, "oi");
  const sessao = await waitUntil(() =>
    prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: telefone } })
  );
  await prisma.chatSession.update({ where: { id: sessao!.id }, data: { botState: "done" } });
  atendente.send({ type: "agent.open", session_id: sessao!.id });
  atendente.send({ type: "agent.assign", session_id: sessao!.id });
  await waitUntil(async () => {
    const s = await prisma.chatSession.findUnique({ where: { id: sessao!.id } });
    return s?.status === "active" ? s : null;
  });
  return sessao!.id;
}

beforeAll(async () => {
  zapi = startFakeZapi();
  await configureWorkspace(workspace, zapi.baseUrl);

  workspaceId = await criarWorkspacePlane(workspace);
  entidadeId = await criarEntidade(workspaceId, "Prefeitura de Teste");
  responsavelId = await criarResponsavel(workspaceId, {
    nome: "Maria Responsável",
    telefone: telefoneCadastrado,
    entityId: entidadeId,
  });
  await criarResponsavel(workspaceId, {
    nome: "João Sem Nono",
    telefone: telefoneSemNono,
    entityId: entidadeId,
  });

  const usuario = await resolveTestAttendant();
  atendente = await connectAttendant(workspace, await signPlaneToken(usuario.id, usuario.email));
}, 30000);

afterAll(async () => {
  atendente?.close();
  zapi?.stop();
  await cleanWorkspace(workspace);
  await limparWorkspacePlane(workspace);
});

describe("identification by phone", () => {
  test("registered number: the bot confirms by the Owner name and links the session", async () => {
    await sendWhatsAppText(workspace, telefoneCadastrado, "bom dia", "Zé do Celular");

    // The registration name beats the profile name WhatsApp sent.
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("Você é Maria Responsável"));

    const sessao = await waitUntil(async () => {
      const s = await prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: telefoneCadastrado } });
      return s?.entityContactId ? s : null;
    });
    expect(sessao!.entityContactId).toBe(responsavelId);
    expect(sessao!.clientName).toBe("Maria Responsável");
    expect(sessao!.botState).toBe("confirm_contact");
  }, 20000);

  test("a registration without the ninth digit is found by whoever arrives with it", async () => {
    await sendWhatsAppText(workspace, telefoneComNono, "oi", "Desconhecido");
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("Você é João Sem Nono"));
  }, 20000);

  test("unknown number keeps falling into the name question", async () => {
    zapi.reset();
    await sendWhatsAppText(workspace, telefoneDesconhecido, "oi", "");
    await zapi.waitFor((c) => c.action === "send-text" && String(c.body.message).includes("qual é o seu nome"));

    const sessao = await waitUntil(() =>
      prisma.chatSession.findFirst({ where: { workspaceId: workspace, clientPhone: telefoneDesconhecido } })
    );
    expect(sessao!.entityContactId).toBeNull();
  }, 20000);
});

describe("registration at closure", () => {
  test("a client without registration becomes an Owner in entity_contacts", async () => {
    const sessionId = await abrirAtendimento(telefoneDesconhecido);
    atendente.send({
      type: "agent.close",
      session_id: sessionId,
      contact: { name: "Carlos Novo", email: "carlos@prefeitura.test", entity_id: entidadeId },
    });

    const sessao = await waitUntil(async () => {
      const s = await prisma.chatSession.findUnique({ where: { id: sessionId } });
      return s?.entityContactId ? s : null;
    });
    expect(sessao).not.toBeNull();

    const responsavel = await buscarResponsavel(sessao!.entityContactId!);
    expect(responsavel.name).toBe("Carlos Novo");
    expect(responsavel.email).toBe("carlos@prefeitura.test");
    expect(responsavel.entityId).toBe(entidadeId);
    // The service phone enters on its own: it is the key to the next conversation.
    expect(responsavel.phoneDigits).toBe(telefoneDesconhecido);
    expect(responsavel.externalSource).toBe("chat");

    // The chat contact (history) keeps existing and follows the registration.
    const contato = await prisma.contact.findFirst({ where: { workspaceId: workspace, phone: telefoneDesconhecido } });
    expect(contato!.name).toBe("Carlos Novo");
    expect(contato!.entityId).toBe(entidadeId);
  }, 30000);

  test("an already registered client is updated, not duplicated", async () => {
    const antes = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT count(*) AS total FROM entity_contacts
       WHERE workspace_id = ${workspaceId}::uuid AND phone_digits = ${telefoneCadastrado}`;

    const sessionId = await abrirAtendimento(telefoneCadastrado);
    atendente.send({
      type: "agent.close",
      session_id: sessionId,
      contact: { name: "Maria Responsável", email: "maria@prefeitura.test" },
    });

    const atualizado = await waitUntil(async () => {
      const r = await buscarResponsavel(responsavelId);
      return r?.email === "maria@prefeitura.test" ? r : null;
    });
    expect(atualizado).not.toBeNull();

    const depois = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT count(*) AS total FROM entity_contacts
       WHERE workspace_id = ${workspaceId}::uuid AND phone_digits = ${telefoneCadastrado}`;
    expect(Number(depois[0]!.total)).toBe(Number(antes[0]!.total));

    const sessao = await prisma.chatSession.findUnique({ where: { id: sessionId } });
    expect(sessao!.entityContactId).toBe(responsavelId);
  }, 30000);

  test("without an entity the closure is rejected and the attendant is notified", async () => {
    const sessionId = await abrirAtendimento(telefoneDesconhecido2);
    atendente.send({ type: "agent.close", session_id: sessionId });
    const erro = await atendente.waitFor((e) => e.type === "error" && e.action === "session.close" && e.session_id === sessionId);
    expect(erro.detail).toBe("Informe a entidade para encerrar.");
    expect((await prisma.chatSession.findUnique({ where: { id: sessionId } }))!.status).not.toBe("closed");
  }, 30000);

  test("closure without an informed registration, with the entity, only closes the service", async () => {
    const sessionId = await abrirAtendimento(telefoneComNono);
    atendente.send({ type: "agent.close", session_id: sessionId, entity_id: entidadeId });

    const fechada = await waitUntil(async () => {
      const s = await prisma.chatSession.findUnique({ where: { id: sessionId } });
      return s?.status === "closed" ? s : null;
    });
    expect(fechada).not.toBeNull();
  }, 30000);
});
