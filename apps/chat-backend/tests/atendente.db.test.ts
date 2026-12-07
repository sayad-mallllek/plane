/**
 * W05 routes and services in the test process (`module.handle`), against the database:
 * canned phrases, access key, alert pause (and the `checkSla` that no longer talks
 * to the customer), registration during the conversation, conversation started by the
 * contact, holidays, manager, monitor and the contact photo.
 * Fake Z-API; the photo is downloaded by an injected `fetch`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { atendenteModule } from "@/atendente/rotas";
import { refreshFotoDoResponsavel } from "@/atendente/foto.service";
import { readDataLocal } from "@/atendente/fuso";
import { isWithinBusinessHours } from "@/presence";
import { checkSla } from "@/timers";
import { register, unregister } from "@/ws/hub";
import {
  cleanWorkspace,
  configureWorkspace,
  criarEntidade,
  criarResponsavel,
  ensureAtendenteNoEspaco,
  limparWorkspacePlane,
  resolveTestAttendant,
  signPlaneToken,
  startFakeZapi,
  uniqueWorkspace,
  waitUntil,
  type FakeZapi,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wsw05");
const outroSlug = uniqueWorkspace("wsw05outro");
let zapi: FakeZapi;
let admin: { id: string; token: string };
let atendente: { id: string; token: string };
let estranho: { id: string; token: string };
let workspaceUuid: string;
let entidade: string;
let entidadeDeOutroEspaco: string;
let projeto: string;
let responsavel: string;

const MIN = 60_000;

async function call(method: string, path: string, body?: unknown, auth: string | null = admin.token) {
  const res = await atendenteModule.handle(
    new Request(`http://chat.local${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const createUser = async (nome: string) => {
  const email = `${nome}-${slug}@teste.local`;
  const [linha] = (await prisma.$queryRaw`
    INSERT INTO users (id, created_at, updated_at, email, username, display_name, first_name, last_name, password,
                       is_active, is_email_verified, is_password_autoset, is_instance_admin, is_superuser, is_staff)
    VALUES (gen_random_uuid(), now(), now(), ${email}, ${email}, ${nome}, ${nome}, '', 'x',
            true, true, false, false, false, false)
    RETURNING id::text AS id`) as Array<{ id: string }>;
  return { id: linha!.id, token: await signPlaneToken(linha!.id, email) };
};

const createSessao = (dados: Record<string, unknown> = {}) =>
  prisma.chatSession.create({
    data: {
      workspaceId: slug,
      protocol: `W5-${crypto.randomUUID().slice(0, 12)}`,
      channel: "native",
      status: "active",
      botState: "done",
      assignedAttendantId: admin.id,
      ...dados,
    },
  });

beforeAll(async () => {
  zapi = startFakeZapi();
  await configureWorkspace(slug, zapi.baseUrl);
  const user = await resolveTestAttendant();
  admin = { id: user.id, token: await signPlaneToken(user.id, user.email) };
  await ensureAtendenteNoEspaco(slug, admin.id);
  atendente = await createUser("atendente");
  estranho = await createUser("estranho");
  const [ws] = (await prisma.$queryRaw`SELECT id::text AS id FROM workspaces WHERE slug = ${slug}`) as Array<{
    id: string;
  }>;
  workspaceUuid = ws!.id;
  // Role with only `chat.atender`: serves, but does not configure or manage.
  await prisma.$executeRaw`
    INSERT INTO workflow_roles (id, created_at, updated_at, workspace_id, name, key, level, is_system, permissions)
    VALUES (gen_random_uuid(), now(), now(), ${workspaceUuid}::uuid, 'Atendimento', 'atendimento', 6, true,
            '["chat.atender"]'::jsonb)`;
  await prisma.$executeRaw`
    INSERT INTO workspace_members (id, created_at, updated_at, workspace_id, member_id, role, is_active)
    VALUES (gen_random_uuid(), now(), now(), ${workspaceUuid}::uuid, ${atendente.id}::uuid, 6, true)`;
  entidade = await criarEntidade(workspaceUuid, "Test City Hall");
  await ensureAtendenteNoEspaco(outroSlug, admin.id);
  const [outro] = (await prisma.$queryRaw`SELECT id::text AS id FROM workspaces WHERE slug = ${outroSlug}`) as Array<{
    id: string;
  }>;
  entidadeDeOutroEspaco = await criarEntidade(outro!.id, "Outside Entity");
  projeto = crypto.randomUUID();
  await prisma.$executeRaw`
    INSERT INTO projects (id, created_at, updated_at, workspace_id, name, identifier)
    VALUES (${projeto}::uuid, now(), now(), ${workspaceUuid}::uuid, 'SIART', 'SIA')`;
  responsavel = await criarResponsavel(workspaceUuid, {
    nome: "Maria Contact",
    telefone: "67999887766",
    entityId: entidade,
  });
  await prisma.$executeRaw`
    INSERT INTO entity_contact_projects (id, created_at, contact_id, project_id, workspace_id)
    VALUES (gen_random_uuid(), now(), ${responsavel}::uuid, ${projeto}::uuid, ${workspaceUuid}::uuid)`;
});

afterAll(async () => {
  zapi?.stop();
  await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  await cleanWorkspace(slug);
  await limparWorkspacePlane(slug);
  await limparWorkspacePlane(outroSlug);
  await prisma.$executeRaw`DELETE FROM users WHERE email LIKE ${`%-${slug}@teste.local`}`;
});

describe("frases prontas", () => {
  it("someone outside the space: 403; without login: 401", async () => {
    expect((await call("GET", `/workspaces/${slug}/frases/`, undefined, null)).status).toBe(401);
    expect((await call("GET", `/workspaces/${slug}/frases/`, undefined, estranho.token)).status).toBe(403);
  });

  it("the administrator creates, edits, lists in order and deletes", async () => {
    const b = await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "Bom dia!", ordem: 2 });
    expect(b.status).toBe(201);
    const a = await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "Aguarde.", ordem: 1 });
    expect((await call("GET", `/workspaces/${slug}/frases/`, undefined, atendente.token)).body.results).toMatchObject([
      { texto: "Aguarde.", ordem: 1 },
      { texto: "Bom dia!", ordem: 2 },
    ]);
    const editada = await call("PATCH", `/workspaces/${slug}/config/frases/${a.body.id}/`, {
      texto: "Please wait.",
    });
    expect(editada.body).toMatchObject({ id: a.body.id, texto: "Please wait.", ordem: 1 });
    expect((await call("DELETE", `/workspaces/${slug}/config/frases/${b.body.id}/`)).status).toBe(200);
    expect((await call("GET", `/workspaces/${slug}/frases/`)).body.results).toHaveLength(1);
    await call("DELETE", `/workspaces/${slug}/config/frases/${a.body.id}/`);
  });

  it("texto vazio volta no campo", async () => {
    const r = await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "" });
    expect(r.status).toBe(400);
    expect(r.body.errors).toEqual([{ path: "texto", message: "Enter the phrase text." }]);
  });

  it("whoever only serves does not configure", async () => {
    expect((await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "x" }, atendente.token)).status).toBe(
      403
    );
  });

  it("the default phrases are added only once", async () => {
    const primeira = await call("POST", `/workspaces/${slug}/config/frases/padrao/`);
    expect(primeira.status).toBe(200);
    expect(primeira.body.results).toHaveLength(7);
    expect((await call("POST", `/workspaces/${slug}/config/frases/padrao/`)).body.results).toHaveLength(7);
    await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  });
});

describe("the agent's own phrases", () => {
  const minhas = `/workspaces/${slug}/frases/`;

  it("whoever only serves creates, edits and deletes their own phrases", async () => {
    const criada = await call("POST", minhas, { texto: "Let me check that for you.", ordem: 0 }, atendente.token);
    expect(criada.status).toBe(201);
    expect(criada.body).toMatchObject({ texto: "Let me check that for you.", escopo: "pessoal" });

    const editada = await call("PATCH", `${minhas}${criada.body.id}/`, { texto: "Checking now." }, atendente.token);
    expect(editada.body).toMatchObject({ id: criada.body.id, texto: "Checking now.", escopo: "pessoal" });

    expect((await call("DELETE", `${minhas}${criada.body.id}/`, undefined, atendente.token)).status).toBe(200);
    expect(await prisma.chatFrasePronta.count({ where: { workspaceId: slug } })).toBe(0);
  });

  it("the composer shows the space ones and their own; another agent's, no", async () => {
    await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "From the space.", ordem: 0 });
    await call("POST", minhas, { texto: "Minha.", ordem: 0 }, atendente.token);
    await call("POST", minhas, { texto: "Do administrador.", ordem: 0 });

    const vistas = (await call("GET", minhas, undefined, atendente.token)).body.results;
    expect(vistas.map((f: { texto: string; escopo: string }) => [f.texto, f.escopo]).toSorted()).toEqual([
      ["From the space.", "espaco"],
      ["Minha.", "pessoal"],
    ]);
    await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  });

  it("the configuration lists and changes only the space phrases", async () => {
    const pessoal = await call("POST", minhas, { texto: "Administrator personal." });
    await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "From the space." });

    const config = (await call("GET", `/workspaces/${slug}/config/frases/`)).body.results;
    expect(config.map((f: { texto: string }) => f.texto)).toEqual(["From the space."]);
    expect((await call("PATCH", `/workspaces/${slug}/config/frases/${pessoal.body.id}/`, { texto: "x" })).status).toBe(
      404
    );
    await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  });

  it("nobody changes another person's phrase or the space one through the personal route", async () => {
    const doEspaco = await call("POST", `/workspaces/${slug}/config/frases/`, { texto: "From the space." });
    const doAdmin = await call("POST", minhas, { texto: "Do administrador." });

    expect((await call("PATCH", `${minhas}${doEspaco.body.id}/`, { texto: "x" }, atendente.token)).status).toBe(404);
    expect((await call("DELETE", `${minhas}${doAdmin.body.id}/`, undefined, atendente.token)).status).toBe(404);
    expect(await prisma.chatFrasePronta.count({ where: { workspaceId: slug } })).toBe(2);
    await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  });

  it("empty text comes back on the field; someone outside the space cannot create", async () => {
    const vazia = await call("POST", minhas, { texto: " " }, atendente.token);
    expect(vazia.status).toBe(400);
    expect(vazia.body.errors).toEqual([{ path: "texto", message: "Enter the phrase text." }]);
    expect((await call("POST", minhas, { texto: "x" }, estranho.token)).status).toBe(403);
  });

  it("the space default phrases are added even with personal phrases registered", async () => {
    await call("POST", minhas, { texto: "Minha." }, atendente.token);
    const padrao = await call("POST", `/workspaces/${slug}/config/frases/padrao/`);
    expect(padrao.body.results).toHaveLength(7);
    await prisma.chatFrasePronta.deleteMany({ where: { workspaceId: slug } });
  });
});

describe("remote access key", () => {
  it("without a key: 400 on the field", async () => {
    const s = await createSessao();
    const r = await call("POST", `/workspaces/${slug}/sessions/${s.id}/chave/`, { chave: " " });
    expect(r.status).toBe(400);
    expect(r.body.errors).toEqual([{ path: "chave", message: "Enter the access key." }]);
  });

  it("conversation from another space: 404", async () => {
    const s = await createSessao({ workspaceId: outroSlug });
    expect((await call("POST", `/workspaces/${slug}/sessions/${s.id}/chave/`, { chave: "1" })).status).toBe(404);
    await prisma.chatSession.delete({ where: { id: s.id } });
  });

  it("on the site it becomes a message of type chave", async () => {
    const s = await createSessao();
    const r = await call("POST", `/workspaces/${slug}/sessions/${s.id}/chave/`, { chave: "123 456 789" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: "chave", text: "123 456 789", sender: "attendant" });
  });

  it("on WhatsApp it goes in bold, always with the agent name", async () => {
    const s = await createSessao({ channel: "whatsapp", clientPhone: "5567999000111" });
    zapi.reset();
    await call("POST", `/workspaces/${slug}/sessions/${s.id}/chave/`, { chave: "AB-12" });
    const comNome = await zapi.waitFor((c) => c.action === "send-text");
    expect(comNome.body.message).toMatch(/^\*.+\*:\nRemote access key: \*AB-12\*$/);
    zapi.reset();
    await call("POST", `/workspaces/${slug}/sessions/${s.id}/chave/`, { chave: "CD-34", without_sender_name: true });
    const pediuSemNome = await zapi.waitFor((c) => c.action === "send-text");
    expect(pediuSemNome.body.message).toMatch(/^\*.+\*:\nRemote access key: \*CD-34\*$/);
  });
});

describe("unanswered customer alert", () => {
  it("pause and resume the conversation alert", async () => {
    const s = await createSessao();
    const pausada = await call("POST", `/workspaces/${slug}/sessions/${s.id}/sla-alert/pause/`);
    expect(pausada.status).toBe(200);
    expect(pausada.body.sla_alert_paused_until).not.toBeNull();
    const retomada = await call("POST", `/workspaces/${slug}/sessions/${s.id}/sla-alert/resume/`);
    expect(retomada.body.sla_alert_paused_until).toBeNull();
  });

  it("the alert goes only to the agent, never to the customer, and respects the pause", async () => {
    const velha = new Date(Date.now() - 15 * MIN);
    const esperando = await createSessao({ lastClientMessageAt: velha, assignedAttendantId: atendente.id });
    const pausada = await createSessao({
      lastClientMessageAt: velha,
      assignedAttendantId: atendente.id,
      slaAlertPausedAt: new Date(),
    });
    const recebidos: Array<{ quem: string; payload: any }> = [];
    const sockets = [
      { id: `c-${esperando.id}`, kind: "client" as const, sessionId: esperando.id },
      { id: `c-${pausada.id}`, kind: "client" as const, sessionId: pausada.id },
      { id: `a-${atendente.id}`, kind: "attendant" as const, userId: atendente.id },
    ];
    for (const s of sockets)
      register({
        ...s,
        workspaceId: slug,
        send: (payload) => recebidos.push({ quem: s.kind, payload }),
        alive: true,
        lastPongAt: Date.now(),
      });
    try {
      await checkSla();
    } finally {
      for (const s of sockets) unregister(s.id);
    }
    const alertas = recebidos.filter((r) => r.payload?.type === "alert.sla");
    expect(alertas.map((a) => [a.quem, a.payload.session_id])).toEqual([["attendant", esperando.id]]);
  });
});

describe("cadastro durante o atendimento", () => {
  it("sets entity and system and returns them with the names", async () => {
    const s = await createSessao();
    const r = await call("PATCH", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, {
      entity_id: entidade,
      project_id: projeto,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      entity: { id: entidade, name: "Test City Hall" },
      project: { id: projeto, identifier: "SIA", name: "SIART" },
      session: { entity_id: entidade, project_id: projeto, project_identifier: "SIA" },
    });
  });

  it("the chosen contact brings their entity", async () => {
    const s = await createSessao();
    const r = await call("PATCH", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, { entity_contact_id: responsavel });
    expect(r.body).toMatchObject({
      entity: { id: entidade },
      responsavel: { id: responsavel, name: "Maria Contact", entity_id: entidade },
    });
  });

  it("invalid id or one from another space comes back on the field", async () => {
    const s = await createSessao();
    const invalido = await call("PATCH", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, { entity_id: "x" });
    expect(invalido.status).toBe(400);
    expect(invalido.body.errors).toEqual([{ path: "entity_id", message: "Invalid entity." }]);
    const deFora = await call("PATCH", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, {
      entity_id: entidadeDeOutroEspaco,
    });
    expect(deFora.status).toBe(400);
    expect(deFora.body.errors).toEqual([{ path: "entity_id", message: "Entity not found in this space." }]);
  });

  it("vazio limpa", async () => {
    const s = await createSessao({ entityId: entidade });
    const r = await call("PATCH", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, { entity_id: "" });
    expect(r.body.entity).toBeNull();
  });

  it("the read returns the customer technical data", async () => {
    const s = await createSessao({ clientInfo: { versao: "3.1", so: "Windows 11" } });
    const r = await call("GET", `/workspaces/${slug}/sessions/${s.id}/cadastro/`, undefined, atendente.token);
    expect(r.body.session.client_info).toEqual({ versao: "3.1", so: "Windows 11" });
  });
});

describe("WhatsApp conversation started from the contact", () => {
  it("opens with the record entity and system and sends the first message", async () => {
    zapi.reset();
    const r = await call("POST", `/workspaces/${slug}/sessions/whatsapp/responsavel/`, {
      entity_contact_id: responsavel,
      message: "Hello, Maria!",
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      channel: "whatsapp",
      status: "active",
      client_name: "Maria Contact",
      client_phone: "5567999887766",
      entity_contact_id: responsavel,
      entity_id: entidade,
      project_id: projeto,
      assigned_attendant_id: admin.id,
    });
    const envio = await zapi.waitFor((c) => c.action === "send-text");
    expect(envio.body.phone).toBe("5567999887766");
  });

  it("a conversation is already open with the number: 409 with the conversation", async () => {
    const r = await call("POST", `/workspaces/${slug}/sessions/whatsapp/responsavel/`, {
      entity_contact_id: responsavel,
    });
    expect(r.status).toBe(409);
    expect(r.body.session_id).toBeTruthy();
  });

  it("contact without a phone comes back on the field", async () => {
    const semTelefone = await criarResponsavel(workspaceUuid, { nome: "No Phone" });
    const r = await call("POST", `/workspaces/${slug}/sessions/whatsapp/responsavel/`, {
      entity_contact_id: semTelefone,
    });
    expect(r.status).toBe(400);
    expect(r.body.errors).toEqual([{ path: "entity_contact_id", message: "This requester has no phone number." }]);
  });
});

describe("feriados", () => {
  it("saves, reads and closes service on the day", async () => {
    const hoje = readDataLocal(new Date(), "UTC");
    expect(await isWithinBusinessHours(slug)).toBe(true);
    const invalido = await call("PUT", `/workspaces/${slug}/config/feriados/`, {
      feriados: [{ date: "x", label: "" }],
    });
    expect(invalido.status).toBe(400);
    const r = await call("PUT", `/workspaces/${slug}/config/feriados/`, {
      feriados: [{ date: hoje, label: "Test holiday" }],
    });
    expect(r.status).toBe(200);
    expect((await call("GET", `/workspaces/${slug}/config/feriados/`)).body.results).toEqual([
      { date: hoje, label: "Test holiday", recorrente: false },
    ]);
    expect(await isWithinBusinessHours(slug)).toBe(false);
    await call("PUT", `/workspaces/${slug}/config/feriados/`, { feriados: [] });
    expect(await isWithinBusinessHours(slug)).toBe(true);
  });

  it("whoever only serves does not change it", async () => {
    expect((await call("PUT", `/workspaces/${slug}/config/feriados/`, { feriados: [] }, atendente.token)).status).toBe(
      403
    );
  });
});

describe("conversation manager", () => {
  it("only whoever manages", async () => {
    expect((await call("GET", `/workspaces/${slug}/gerenciador/`, undefined, atendente.token)).status).toBe(403);
  });

  it("filters, paginates and brings the old history", async () => {
    const antiga = new Date("2025-01-10T12:00:00Z");
    await createSessao({
      status: "closed",
      createdAt: antiga,
      closedAt: antiga,
      entityId: entidade,
      clientPhone: "556711",
    });
    await createSessao({ status: "closed", createdAt: antiga, closedAt: antiga, assignedAttendantId: atendente.id });
    const todos = await call("GET", `/workspaces/${slug}/gerenciador/?from=2025-01-10&to=2025-01-10&per_page=1`);
    expect(todos.status).toBe(200);
    expect(todos.body).toMatchObject({ count: 2, page: 1, per_page: 1, total_pages: 2 });
    expect(todos.body.results).toHaveLength(1);
    const porEntidade = await call(
      "GET",
      `/workspaces/${slug}/gerenciador/?entity_id=${entidade}&from=2025-01-01&to=2025-12-31`
    );
    expect(porEntidade.body.count).toBe(1);
    expect(porEntidade.body.results[0]).toMatchObject({ entity_name: "Test City Hall", client_phone: "556711" });
    const porAtendente = await call(
      "GET",
      `/workspaces/${slug}/gerenciador/?attendant_id=${atendente.id}&to=2025-12-31`
    );
    expect(porAtendente.body.results.map((r: any) => r.attendant_name)).toEqual(["atendente"]);
  });
});

describe("live monitor", () => {
  it("only whoever manages", async () => {
    expect((await call("GET", `/workspaces/${slug}/monitor/`, undefined, atendente.token)).status).toBe(403);
  });

  it("queue with wait, active with idle time, abandonment of the day and times", async () => {
    const agora = Date.now();
    const naFila = await createSessao({
      status: "queued",
      assignedAttendantId: null,
      createdAt: new Date(agora - 7 * MIN),
    });
    const parada = await createSessao({
      lastClientMessageAt: new Date(agora - 12 * MIN),
      lastAttendantMessageAt: new Date(agora - 20 * MIN),
    });
    await createSessao({ status: "closed", closedAt: new Date(), endKind: "inatividade", abandonType: 5 });
    const r = await call("GET", `/workspaces/${slug}/monitor/`);
    expect(r.status).toBe(200);
    const fila = r.body.fila.find((f: any) => f.id === naFila.id);
    expect(fila.espera_seg).toBeGreaterThanOrEqual(7 * 60 - 1);
    const ativa = r.body.ativos.find((a: any) => a.id === parada.id);
    expect(ativa).toMatchObject({ aguardando: "atendente" });
    expect(ativa.parado_seg).toBeGreaterThanOrEqual(12 * 60 - 1);
    expect(r.body.hoje.abandonados).toBeGreaterThanOrEqual(1);
    expect(r.body.hoje.por_tipo_abandono).toContainEqual(expect.objectContaining({ tipo: 5 }));
    expect(r.body.tempos).toHaveProperty("fila");
    expect(r.body.tempos).toHaveProperty("resposta");
  });
});

describe("contact photo", () => {
  it("copies the WhatsApp photo and only fetches again after 30 days", async () => {
    let downloads = 0;
    const baixar = async () => {
      downloads += 1;
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "Content-Type": "image/jpeg" } });
    };
    await refreshFotoDoResponsavel(slug, responsavel, "https://pps.whatsapp.net/v/foto.jpg", { baixar });
    const [linha] =
      (await prisma.$queryRaw`SELECT photo FROM entity_contacts WHERE id = ${responsavel}::uuid`) as Array<{
        photo: string;
      }>;
    expect(linha!.photo).toMatch(/\/media\/responsaveis\/.+\.jpg\?mime=image%2Fjpeg&v=\d+$/);
    await refreshFotoDoResponsavel(slug, responsavel, "https://pps.whatsapp.net/v/foto.jpg", { baixar });
    expect(downloads).toBe(1);
  });

  it("a link that is not https, or a response that is not an image, saves nothing", async () => {
    const outro = await criarResponsavel(workspaceUuid, { nome: "No photo" });
    await refreshFotoDoResponsavel(slug, outro, "http://inseguro/foto.jpg", {
      baixar: async () => new Response("x", { headers: { "Content-Type": "image/jpeg" } }),
    });
    await refreshFotoDoResponsavel(slug, outro, "https://pps.whatsapp.net/v/x", {
      baixar: async () => new Response("<html>", { headers: { "Content-Type": "text/html" } }),
    });
    const foto = await waitUntil(async () => {
      const [l] = (await prisma.$queryRaw`SELECT photo FROM entity_contacts WHERE id = ${outro}::uuid`) as Array<{
        photo: string | null;
      }>;
      return l?.photo ?? "vazia";
    }, 300);
    expect(foto).toBe("vazia");
  });
});
