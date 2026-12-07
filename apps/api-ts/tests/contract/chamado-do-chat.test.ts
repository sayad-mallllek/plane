/**
 * Request opened from a chat conversation.
 *
 * Before, the button only created the request with a link to the conversation: the request
 * did not know where it came from, the conversation did not know it became a request, and whoever took
 * the request had to open the chat to read what the customer said. Now the
 * transcript and the files come along, the urgent priority ("cliente parado")
 * and the module are set on opening, and the request points to the conversation
 * (`external_source = "chat"`, `external_id = <sessão>`).
 *
 * The conversation files come from the chat-backend /media route: the API server
 * under test needs CHAT_INTERNAL_URL=http://localhost:8299 (served here).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createEntity,
  createMemberWithToken,
  createModule,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PORTA_DO_CHAT_FALSO = 8299;

let chatFalso: ReturnType<typeof Bun.serve>;
let admin: ReturnType<typeof apiClient>;
let wsSlug: string;
let wsId: string;
let projetoId: string;
let moduloId: string;
let entidadeId: string;

/** The conversation is born with the test entity: opening a request requires an entity. `entityId: null` removes it. */
async function createConversa(slug: string, dados: Record<string, unknown> = {}) {
  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO chat_sessions (id, protocol, channel, workspace_id, client_name, client_phone, status, entity_id, created_at)
     VALUES ($1::uuid, $2, 'whatsapp', $3, 'Maria da Prefeitura', '5567999990000', 'active', $4::uuid, now())`,
    id,
    `P-${id.slice(0, 8)}`,
    slug,
    "entityId" in dados ? (dados.entityId as string | null) : entidadeId
  );
  const mensagens: Array<[string, string | null, string | null, string | null, string | null]> = [
    ["client", "O sistema não emite a guia.", null, null, null],
    ["attendant", "Vou abrir um chamado.", null, null, null],
    ["client", null, `${id}/print`, "image/png", "print.png"],
  ];
  await Promise.all(
    mensagens.map(([sender, text, key, mime, nome], i) =>
      prisma.$executeRawUnsafe(
        `INSERT INTO chat_messages (id, session_id, sender, sender_name, type, text, media_key, media_mime, media_name, created_at)
         VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, $5, $6, $7, $8, now() + ($9 || ' seconds')::interval)`,
        id,
        sender,
        sender === "attendant" ? "Ana" : null,
        key ? "image" : "text",
        text,
        key,
        mime,
        nome,
        String(i)
      )
    )
  );
  return id;
}

const url = (projeto = projetoId) => `/workspaces/${wsSlug}/projects/${projeto}/inbox-issues/from-chat/`;

beforeAll(async () => {
  chatFalso = Bun.serve({
    port: PORTA_DO_CHAT_FALSO,
    fetch: () => new Response(PNG, { headers: { "Content-Type": "image/png" } }),
  });
  await cleanDb();
  await prisma.$executeRawUnsafe(`DELETE FROM chat_messages`).catch(() => {});
  await prisma.$executeRawUnsafe(`DELETE FROM chat_sessions`).catch(() => {});
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  wsId = ws.id;
  projetoId = (await createProject(ws.id, dono.id)).id;
  moduloId = (await createModule(projetoId, ws.id, { name: "Tributos" })).id;
  entidadeId = (await createEntity(ws.id, { name: "Prefeitura de Teste" })).id;
});

afterAll(() => chatFalso?.stop(true));

describe("POST .../inbox-issues/from-chat/", () => {
  let sessaoId: string;
  let chamadoId: string;

  it("opens the request with the transcript, files, urgent priority, module and entity", async () => {
    sessaoId = await createConversa(wsSlug, { entityId: entidadeId });
    const res = await admin.post(url(), {
      session_id: sessaoId,
      name: "Guia não emite",
      priority: "urgent",
      module_id: moduloId,
      chat_url: "https://plane.local/q/chat-view/P",
    });
    expect(res.status).toBe(201);
    const corpo = (await res.json()) as any;
    chamadoId = corpo.issue.id;
    expect(corpo.issue.label).toMatch(/-\d+$/);
    const projeto = await prisma.project.findUniqueOrThrow({ where: { id: corpo.issue.project_id } });
    expect(corpo.issue.project_name).toBe(projeto.name);
    expect(corpo.anexos).toBe(1);

    const chamado = await prisma.issue.findUniqueOrThrow({ where: { id: chamadoId } });
    expect(chamado).toMatchObject({
      name: "Guia não emite",
      priority: "urgent",
      externalSource: "chat",
      externalId: sessaoId,
      entityId: entidadeId,
    });
    expect(chamado.descriptionHtml).toContain("O sistema não emite a guia.");
    expect(chamado.descriptionHtml).toContain("Vou abrir um chamado.");
    expect(chamado.descriptionHtml).toContain("https://plane.local/q/chat-view/P");

    expect(await prisma.intakeIssue.count({ where: { issueId: chamadoId } })).toBe(1);
    expect(await prisma.moduleIssue.count({ where: { issueId: chamadoId, moduleId: moduloId } })).toBe(1);
    const anexos = await prisma.issueAttachment.findMany({ where: { issueId: chamadoId } });
    expect(anexos).toHaveLength(1);
    expect((anexos[0]!.attributes as any).name).toBe("print.png");
  });

  it("the same conversation does not become two requests: 409 with the existing request", async () => {
    const res = await admin.post(url(), { session_id: sessaoId });
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).issue_id).toBe(chamadoId);
  });

  it("conversation from another workspace: 404", async () => {
    const outra = await createConversa("outro-espaco");
    expect((await admin.post(url(), { session_id: outra })).status).toBe(404);
  });

  it("module from another system and invalid priority: 422", async () => {
    const conversa = await createConversa(wsSlug);
    const outroProjeto = await createProject(wsId, (await createUser()).id);
    const moduloAlheio = await createModule(outroProjeto.id, wsId);
    expect((await admin.post(url(), { session_id: conversa, module_id: moduloAlheio.id })).status).toBe(422);
    expect((await admin.post(url(), { session_id: conversa, priority: "altissima" })).status).toBe(422);
  });

  it("the entity chosen in the modal prevails over the conversation's", async () => {
    const outra = await createEntity(wsId, { name: "Câmara de Teste" });
    const conversa = await createConversa(wsSlug, { entityId: entidadeId });
    const res = await admin.post(url(), { session_id: conversa, entity_id: outra.id });
    expect(res.status).toBe(201);
    const chamado = await prisma.issue.findUniqueOrThrow({ where: { id: ((await res.json()) as any).issue.id } });
    expect(chamado.entityId).toBe(outra.id);
  });

  it("entity from another workspace: 422 on the entity_id field", async () => {
    const outroEspaco = await createWorkspace((await createUser()).id);
    const alheia = await createEntity(outroEspaco.id, { name: "Entidade Alheia" });
    const res = await admin.post(url(), { session_id: await createConversa(wsSlug), entity_id: alheia.id });
    expect(res.status).toBe(422);
    expect(((await res.json()) as any).errors).toEqual([
      { path: "entity_id", message: "A entidade não foi encontrada neste espaço." },
    ]);
  });

  it("without an entity in the conversation or the modal: 422 on the entity_id field", async () => {
    const res = await admin.post(url(), { session_id: await createConversa(wsSlug, { entityId: null }) });
    expect(res.status).toBe(422);
    expect(((await res.json()) as any).errors).toEqual([{ path: "entity_id", message: "Informe a entidade." }]);
  });

  it("through the conversation the description is the transcript: the complement is not required", async () => {
    const res = await admin.post(url(), { session_id: await createConversa(wsSlug) });
    expect(res.status).toBe(201);
    // The number the attendant gives to the customer.
    expect(((await res.json()) as any).issue.ticket_number).toMatch(/^\d+-\d{4}$/);
  });

  it("the rich-text complement enters the description as it came, before the conversation", async () => {
    const res = await admin.post(url(), {
      session_id: await createConversa(wsSlug),
      description_html: "<p>Cliente usa a <strong>versão 3</strong>.</p>",
    });
    expect(res.status).toBe(201);
    const chamado = await prisma.issue.findUniqueOrThrow({ where: { id: ((await res.json()) as any).issue.id } });
    expect(chamado.descriptionHtml).toStartWith("<p>Cliente usa a <strong>versão 3</strong>.</p>");
    expect(chamado.descriptionHtml).toContain("O sistema não emite a guia.");
  });

  it("plain-text complement remains escaped, and the empty editor does not enter", async () => {
    const puro = await admin.post(url(), { session_id: await createConversa(wsSlug), description_html: "a < b" });
    const comPuro = await prisma.issue.findUniqueOrThrow({ where: { id: ((await puro.json()) as any).issue.id } });
    expect(comPuro.descriptionHtml).toStartWith("<p>a &lt; b</p>");

    const vazio = await admin.post(url(), { session_id: await createConversa(wsSlug), description_html: "<p></p>" });
    const comVazio = await prisma.issue.findUniqueOrThrow({ where: { id: ((await vazio.json()) as any).issue.id } });
    expect(comVazio.descriptionHtml).not.toStartWith("<p></p>");
  });

  it("system from another workspace: 404", async () => {
    const outroDono = await createUser();
    const alheio = await createProject((await createWorkspace(outroDono.id)).id, outroDono.id);
    const res = await admin.post(url(alheio.id), { session_id: await createConversa(wsSlug) });
    expect(res.status).toBe(404);
  });

  it("whoever cannot open a request in the system: 403", async () => {
    const conversa = await createConversa(wsSlug);
    const visitante = await createMemberWithToken(wsId, 5, projetoId, 5);
    const res = await apiClient(visitante.token).post(url(), { session_id: conversa });
    expect(res.status).toBe(403);
  });

  it("an attendant without a link to the system opens it anyway: the chat action in the workspace is enough", async () => {
    const atendente = await createMemberWithToken(wsId, 6);
    const res = await apiClient(atendente.token).post(url(), { session_id: await createConversa(wsSlug) });
    expect(res.status).toBe(201);
    expect((await res.json()).issue.project_id).toBe(projetoId);
  });

  it("an attendant with chat.abrir_chamado opens it; with the action denied per person, 403", async () => {
    const atendente = await createMemberWithToken(wsId, 6, projetoId, 6);
    const cliente = apiClient(atendente.token);
    expect((await cliente.post(url(), { session_id: await createConversa(wsSlug) })).status).toBe(201);

    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: atendente.user.id },
      data: { revokedActions: ["chat.abrir_chamado"] },
    });
    const res = await cliente.post(url(), { session_id: await createConversa(wsSlug) });
    expect(res.status).toBe(403);
  });
});
