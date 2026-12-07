/**
 * Ouvidoria, internal report, resumes and e-mail list through the real API:
 * permissions by matrix (403 without, 2xx with, grant per person),
 * bot internal routes with service authentication and the ANONYMITY of the
 * report (nothing in the record, in the audit, in the API log nor in the "last use"
 * of the key links the report to whoever made it).
 *
 * Requires an API running against the test database (API_BASE_URL) with
 * CHAT_SERVICE_TOKEN equal to this file's.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  TEST_API_BASE_URL,
  apiClient,
  createApiToken,
  createEntity,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import { setPassword, signIn, withBearer } from "@tests/helpers/session";

type Client = ReturnType<typeof apiClient>;

const SERVICE_TOKEN = process.env.CHAT_SERVICE_TOKEN ?? "token-de-servico-dos-testes";
const CNPJ = "12345678000190";

const interno = (slug: string, caminho: string, init: RequestInit = {}, token: string | null = SERVICE_TOKEN) =>
  fetch(`${TEST_API_BASE_URL}/api/internal/chat/workspaces/${slug}${caminho}`, {
    method: "POST",
    ...init,
    headers: { ...(token ? { "X-Service-Token": token } : {}), ...init.headers },
  });

const internoJson = (slug: string, caminho: string, body: unknown, token?: string | null) =>
  interno(slug, caminho, { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }, token);

/** Waits for the count to stop changing: the trail is written without blocking the response. */
const aguardarContagemEstavel = async (contar: () => Promise<number>, quieto = 400, teto = 3000) => {
  const prazo = Date.now() + teto;
  let anterior = await contar();
  while (Date.now() < prazo) {
    await Bun.sleep(quieto);
    const agora = await contar();
    if (agora === anterior) return agora;
    anterior = agora;
  }
  return anterior;
};

const pdf = (conteudo = "%PDF-1.7\nconteudo") => new Blob([conteudo], { type: "application/pdf" });

const enviarCurriculo = (slug: string, campos: Record<string, string>, arquivo: Blob = pdf()) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  form.append("file", arquivo, "curriculo da ana.pdf");
  return interno(slug, "/curriculos/", { body: form });
};

describe("ouvidoria, report, resumes and e-mail list", () => {
  let slug: string;
  let wsId: string;
  let admin: Client;
  let gestor: Client;
  let membro: Client;
  let membroId: string;
  let membroToken: string;
  let entidadeId: string;
  let projetoId: string;
  let estranho: Client;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    slug = ws.slug;
    wsId = ws.id;
    admin = apiClient((await createApiToken(owner.id)).token);
    gestor = apiClient((await createMemberWithToken(ws.id, 18)).token);
    const m = await createMemberWithToken(ws.id, 15);
    membro = apiClient(m.token);
    membroId = m.user.id;
    membroToken = m.token;
    await seedWorkflowRoles(prisma, ws.id);

    const entidade = await createEntity(ws.id, {
      name: "Prefeitura de Teste",
      cnpj: "12.345.678/0001-90",
      entityType: 2,
    });
    entidadeId = entidade.id;
    projetoId = (await createProject(ws.id, owner.id)).id;

    const outro = await createUser();
    const outroWs = await createWorkspace(outro.id);
    await seedWorkflowRoles(prisma, outroWs.id);
    estranho = apiClient((await createApiToken(outro.id)).token);
  });

  afterAll(() => cleanDb());

  describe("bot internal routes", () => {
    it("without the service token, or with a wrong token: 401", async () => {
      expect((await internoJson(slug, "/ouvidoria/", {}, null)).status).toBe(401);
      expect((await internoJson(slug, "/ouvidoria/", {}, "errado")).status).toBe(401);
    });

    it("a user's badge does not work for the internal route", async () => {
      const res = await fetch(`${TEST_API_BASE_URL}/api/internal/chat/workspaces/${slug}/ouvidoria/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Api-Key": membroToken },
        body: "{}",
      });
      expect(res.status).toBe(401);
    });
  });

  describe("ouvidoria", () => {
    it("the bot registers it; the CNPJ identifies the entity", async () => {
      const res = await internoJson(slug, "/ouvidoria/", {
        kind: "reclamacao",
        cnpj: CNPJ,
        name: "Maria",
        message: "O sistema caiu.",
        phone: "5567999990000",
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ kind: "reclamacao", entity: { id: entidadeId }, is_read: false });
    });

    it("unknown CNPJ comes back on the field", async () => {
      const res = await internoJson(slug, "/ouvidoria/", {
        kind: "sugestao",
        cnpj: "99999999000199",
        name: "X",
        message: "Y",
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).errors).toEqual([
        { path: "cnpj", message: "CNPJ não encontrado. Confira os números e envie de novo." },
      ]);
    });

    it("Membro does not read; Gestor reads, filters, counts and marks it as read (who and when)", async () => {
      expect((await membro.get(`/workspaces/${slug}/ouvidoria/`)).status).toBe(403);
      expect((await membro.get(`/workspaces/${slug}/ouvidoria/unread-count/`)).status).toBe(403);
      expect((await estranho.get(`/workspaces/${slug}/ouvidoria/`)).status).toBe(403);

      expect(await (await gestor.get(`/workspaces/${slug}/ouvidoria/unread-count/`)).json()).toEqual({ count: 1 });
      const lista = (await (
        await gestor.get(`/workspaces/${slug}/ouvidoria/?kind=reclamacao&read=false`)
      ).json()) as any;
      expect(lista.results).toHaveLength(1);
      expect((await (await gestor.get(`/workspaces/${slug}/ouvidoria/?kind=sugestao`)).json()) as any).toMatchObject({
        total_count: 0,
      });

      const id = lista.results[0].id;
      const lida = (await (await admin.post(`/workspaces/${slug}/ouvidoria/${id}/read/`, {})).json()) as any;
      expect(lida.is_read).toBe(true);
      expect(typeof lida.read_at).toBe("string");
      expect(lida.read_by).not.toBeNull();
      expect(await (await gestor.get(`/workspaces/${slug}/ouvidoria/unread-count/`)).json()).toEqual({ count: 0 });
    });

    it("grant per person unlocks it for the Membro", async () => {
      await prisma.workspaceMember.updateMany({
        where: { workspaceId: wsId, memberId: membroId },
        data: { grantedActions: ["ouvidoria.read"] },
      });
      expect((await membro.get(`/workspaces/${slug}/ouvidoria/`)).status).toBe(200);
      await prisma.workspaceMember.updateMany({
        where: { workspaceId: wsId, memberId: membroId },
        data: { grantedActions: [] },
      });
    });
  });

  describe("internal report", () => {
    it("any member reports; required fields come back on the field", async () => {
      const res = await membro.post(`/workspaces/${slug}/denuncias/`, { title: "", description: "" });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).errors.map((e: any) => e.path)).toEqual(["title", "description"]);
      expect((await estranho.post(`/workspaces/${slug}/denuncias/`, { title: "a", description: "b" })).status).toBe(
        403
      );
    });

    it("ANONYMOUS: nothing links the report to the author", async () => {
      await setPassword(membroId);
      const email = (await prisma.user.findUniqueOrThrow({ where: { id: membroId } })).email;
      const jwt = await signIn(email);
      const token = await prisma.apiToken.findFirstOrThrow({ where: { userId: membroId } });
      // Login writes its own audit without waiting: let it settle before counting.
      await Bun.sleep(300);
      const auditoriaAntes = await prisma.auditLog.count();
      const logDeApiAntes = await prisma.apiActivityLog.count();

      // Through the browser (session) and through the API key.
      const pelaSessao = await withBearer(jwt, `/api/v1/workspaces/${slug}/denuncias/`, {
        method: "POST",
        body: JSON.stringify({ title: "Anônima 1", description: "Relato", is_anonymous: true }),
      });
      expect(pelaSessao.status).toBe(201);
      const pelaChave = await membro.post(`/workspaces/${slug}/denuncias/`, {
        title: "Anônima 2",
        description: "Relato",
        is_anonymous: true,
      });
      expect(pelaChave.status).toBe(201);
      await Bun.sleep(200);

      const gravadas = await prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT * FROM denuncias WHERE title LIKE 'Anônima%'`;
      expect(gravadas).toHaveLength(2);
      for (const linha of gravadas) {
        // No column stores the author, nor time; the id is v4 (random, with no embedded instant).
        expect(Object.values(linha).map(String).join("|")).not.toContain(membroId);
        expect(linha.author_id).toBeNull();
        expect(Object.keys(linha).toSorted()).toEqual(
          ["author_id", "description", "id", "is_anonymous", "reported_on", "title", "workspace_id"].toSorted()
        );
        expect((linha.reported_on as Date).getUTCHours()).toBe(0);
        expect((linha.reported_on as Date).getUTCMinutes()).toBe(0);
        expect(String(linha.id)[14]).toBe("4");
      }
      expect(await prisma.auditLog.count()).toBe(auditoriaAntes);
      expect(await prisma.apiActivityLog.count()).toBe(logDeApiAntes);
      const tokenDepois = await prisma.apiToken.findUniqueOrThrow({ where: { id: token.id } });
      expect(tokenDepois.lastUsed?.getTime() ?? null).toBe(token.lastUsed?.getTime() ?? null);
    });

    it("identified: shows the author in the list", async () => {
      expect(
        (await membro.post(`/workspaces/${slug}/denuncias/`, { title: "Com nome", description: "Relato" })).status
      ).toBe(201);
      const lista = (await (await gestor.get(`/workspaces/${slug}/denuncias/`)).json()) as any;
      const comNome = lista.results.find((d: any) => d.title === "Com nome");
      expect(comNome.author.id).toBe(membroId);
      for (const d of lista.results.filter((x: any) => x.is_anonymous)) expect(d.author).toBeNull();
    });

    it("the list is paginated and only for whoever has denuncia.read", async () => {
      expect((await membro.get(`/workspaces/${slug}/denuncias/`)).status).toBe(403);
      const pagina = (await (await admin.get(`/workspaces/${slug}/denuncias/?per_page=2`)).json()) as any;
      expect(pagina.results).toHaveLength(2);
      expect(pagina.next_page_results).toBe(true);
      expect(pagina.total_count).toBe(3);
    });
  });

  describe("resumes", () => {
    let curriculoId: string;

    it("the bot sends the PDF; a file that is not a PDF comes back on the field", async () => {
      const recusado = await enviarCurriculo(slug, { name: "Ana", position: "Programador" }, pdf("MZ nao e pdf"));
      expect(recusado.status).toBe(400);
      expect(((await recusado.json()) as any).errors[0].path).toBe("file");

      const res = await enviarCurriculo(slug, { name: "Ana", position: "Programador", phone: "5567999990000" });
      expect(res.status).toBe(201);
      const criado = (await res.json()) as any;
      expect(criado).toMatchObject({ name: "Ana", position: "Programador", file_name: "curriculo da ana.pdf" });
      curriculoId = criado.id;
    });

    it("Membro does not see it; Gestor filters by position, marks read and interviewed", async () => {
      expect((await membro.get(`/workspaces/${slug}/curriculos/`)).status).toBe(403);
      const lista = (await (await gestor.get(`/workspaces/${slug}/curriculos/?position=progr`)).json()) as any;
      expect(lista.results.map((c: any) => c.id)).toEqual([curriculoId]);
      expect(await (await gestor.get(`/workspaces/${slug}/curriculos/positions/`)).json()).toEqual(["Programador"]);

      const marcado = (await (
        await gestor.patch(`/workspaces/${slug}/curriculos/${curriculoId}/`, { is_read: true, is_interviewed: true })
      ).json()) as any;
      expect(marcado).toMatchObject({ is_read: true, is_interviewed: true });
      expect(marcado.read_by).not.toBeNull();
    });

    it("download returns the PDF, without cache, and goes into the audit", async () => {
      const res = await gestor.get(`/workspaces/${slug}/curriculos/${curriculoId}/download/`);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await res.text()).toBe("%PDF-1.7\nconteudo");
      await Bun.sleep(100);
      expect(
        await prisma.auditLog.count({ where: { entity: "curriculo", entityId: curriculoId, action: "download" } })
      ).toBe(1);
    });

    it("configurable retention period", async () => {
      expect(await (await gestor.get(`/workspaces/${slug}/curriculos/config/`)).json()).toEqual({
        retention_days: 365,
        site_enabled: false,
      });
      const recusado = await gestor.patch(`/workspaces/${slug}/curriculos/config/`, { retention_days: 5 });
      expect(recusado.status).toBe(400);
      expect(((await recusado.json()) as any).errors[0].path).toBe("retention_days");
      expect(
        await (await gestor.patch(`/workspaces/${slug}/curriculos/config/`, { retention_days: 90 })).json()
      ).toEqual({
        retention_days: 90,
        site_enabled: false,
      });
    });

    it("permanent deletion: the record and the file disappear", async () => {
      expect((await gestor.delete(`/workspaces/${slug}/curriculos/${curriculoId}/`)).status).toBe(204);
      expect(await prisma.curriculo.count({ where: { id: curriculoId } })).toBe(0);
      expect((await gestor.get(`/workspaces/${slug}/curriculos/${curriculoId}/download/`)).status).toBe(404);
    });
  });

  describe("bot responsible e-mail", () => {
    it("changes the e-mail and leaves the from/to in the audit", async () => {
      const contato = await prisma.entityContact.create({
        data: { workspaceId: wsId, entityId: entidadeId, name: "Joana", email: "velho@pref.gov.br" },
      });
      const res = await internoJson(slug, "/responsavel-email/", { contact_id: contato.id, email: "Novo@Pref.gov.br" });
      expect(res.status).toBe(200);
      expect((await prisma.entityContact.findUniqueOrThrow({ where: { id: contato.id } })).email).toBe(
        "novo@pref.gov.br"
      );
      const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: "entity_contact", entityId: contato.id } });
      expect(log.changes).toEqual({ email: { de: "velho@pref.gov.br", para: "novo@pref.gov.br" } });

      const invalido = await internoJson(slug, "/responsavel-email/", { contact_id: contato.id, email: "x@" });
      expect(invalido.status).toBe(400);
    });
  });

  describe("list of responsible e-mails", () => {
    beforeAll(async () => {
      const [a, b] = await Promise.all([
        prisma.entityContact.create({
          data: { workspaceId: wsId, entityId: entidadeId, name: "Aceita", email: "aceita@pref.gov.br" },
        }),
        prisma.entityContact.create({
          data: {
            workspaceId: wsId,
            entityId: entidadeId,
            name: "Recusa",
            email: "recusa@pref.gov.br",
            receiveMessages: false,
          },
        }),
      ]);
      await prisma.entityContactProject.create({ data: { contactId: a.id, projectId: projetoId, workspaceId: wsId } });
      await prisma.entityContactProject.create({ data: { contactId: b.id, projectId: projetoId, workspaceId: wsId } });
    });

    it("requires contato.export", async () => {
      expect((await membro.get(`/workspaces/${slug}/contact-emails/`)).status).toBe(403);
      expect((await membro.get(`/workspaces/${slug}/contact-emails/export/`)).status).toBe(403);
    });

    it("filters by system, respects the opt-in and includes internal ones when requested", async () => {
      const porSistema = (await (
        await gestor.get(`/workspaces/${slug}/contact-emails/?project_ids=${projetoId}`)
      ).json()) as any;
      expect(porSistema.emails).toEqual(["aceita@pref.gov.br"]);

      const comInternos = (await (
        await gestor.get(`/workspaces/${slug}/contact-emails/?project_ids=${projetoId}&include_members=true`)
      ).json()) as any;
      expect(comInternos.total).toBeGreaterThan(1);
      expect(comInternos.items.some((i: any) => i.origem === "interno")).toBe(true);

      const porTipo = (await (await gestor.get(`/workspaces/${slug}/contact-emails/?entity_type=9`)).json()) as any;
      expect(porTipo.total).toBe(0);
    });

    it("exports CSV and audits the export", async () => {
      // The trail is written without blocking the response: wait with a timeout, and count
      // only this workspace (other files in the suite also export contacts).
      const doEspaco = { workspaceId: wsId, entity: "entity_contact", action: "export" };
      const countExportacoes = () => prisma.auditLog.count({ where: doEspaco });
      // The trail from the PREVIOUS test (the list, which also audits) may arrive
      // later: wait for the count to stop changing before taking the snapshot.
      const antes = await aguardarContagemEstavel(countExportacoes);
      const res = await gestor.get(`/workspaces/${slug}/contact-emails/export/?entity_id=${entidadeId}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/csv");
      const csv = await res.text();
      expect(csv).toContain("aceita@pref.gov.br;Aceita;Prefeitura de Teste;Contact");
      expect(csv).not.toContain("recusa@pref.gov.br");
      const prazo = Date.now() + 3000;
      while ((await countExportacoes()) <= antes && Date.now() < prazo) await Bun.sleep(50);
      expect(await countExportacoes()).toBe(antes + 1);
    });
  });
});
