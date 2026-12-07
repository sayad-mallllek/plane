/**
 * Audit trail (LGPD) — contract tests.
 *
 * Verifies that user actions really become records (open, view,
 * interact, close, print) and that the query respects the access rule:
 * the whole trail belongs to administrators; the data subject sees only their own accesses.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";

/** The write is asynchronous (it does not block the response) — wait for the record to appear. */
async function waitForLog(where: any, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const log = await prisma.auditLog.findFirst({ where, orderBy: { createdAt: "desc" } });
    if (log) return log;
    await Bun.sleep(75);
  }
  return null;
}

describe("TestAuditTrail", () => {
  let admin: ReturnType<typeof apiClient>;
  let membro: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projectId: string;
  let adminId: string;
  let membroId: string;
  let issueId: string;

  beforeAll(async () => {
    await cleanDb();
    const adminUser = await createUser({ email: "audit-admin@plane.test" });
    adminId = adminUser.id;
    const ws = await createWorkspace(adminUser.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const project = await createProject(ws.id, adminUser.id);
    projectId = project.id;
    admin = apiClient((await createApiToken(adminUser.id)).token);

    const membroUser = await createUser({ email: "audit-membro@plane.test" });
    membroId = membroUser.id;
    await prisma.workspaceMember.create({
      data: { workspaceId: ws.id, memberId: membroUser.id, role: 15, isActive: true },
    });
    await prisma.projectMember.create({
      data: { projectId: project.id, workspaceId: ws.id, memberId: membroUser.id, role: 15, isActive: true },
    });
    membro = apiClient((await createApiToken(membroUser.id)).token);
  });

  afterAll(() => cleanDb());

  const issuesUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/issues/`;
  const auditUrl = () => `/workspaces/${wsSlug}/audit-logs/`;

  it("opening a request generates a creation record", async () => {
    const res = await admin.post(issuesUrl(), { name: "Chamado auditado" });
    expect(res.status).toBe(201);
    issueId = ((await res.json()) as any).id;

    const log = await waitForLog({ entity: "issue", entityId: issueId, action: "create" });
    expect(log).not.toBeNull();
    expect(log!.actorId).toBe(adminId);
    expect(log!.workspaceId).toBe(wsId);
    expect((log!.metadata as any).project_id).toBe(projectId);
  });

  it("viewing a request generates an access record, with the correct actor", async () => {
    const res = await membro.get(`${issuesUrl()}${issueId}/`);
    expect(res.status).toBe(200);

    const log = await waitForLog({ entity: "issue", entityId: issueId, action: "view", actorId: membroId });
    expect(log).not.toBeNull();
    expect(log!.actorEmail).toBe("audit-membro@plane.test");
  });

  it("commenting generates an interaction record linked to the request", async () => {
    const res = await membro.post(`${issuesUrl()}${issueId}/comments/`, { comment_html: "<p>Retorno ao cliente</p>" });
    expect(res.status).toBe(201);
    const commentId = ((await res.json()) as any).id;

    const log = await waitForLog({ entity: "comment", entityId: commentId, action: "comment" });
    expect(log).not.toBeNull();
    expect((log!.metadata as any).issue_id).toBe(issueId);
  });

  it("closing the request (completed state) becomes a closing action, not a generic update", async () => {
    const done = await prisma.state.findFirst({ where: { projectId, group: "completed" } });
    const res = await admin.patch(`${issuesUrl()}${issueId}/`, { state_id: done!.id });
    expect(res.status).toBe(200);

    const log = await waitForLog({ entity: "issue", entityId: issueId, action: "close" });
    expect(log).not.toBeNull();
    expect((log!.changes as any).state?.para).toBe(done!.name);
  });

  it("changing the priority records the from/to diff", async () => {
    const res = await admin.patch(`${issuesUrl()}${issueId}/`, { priority: "urgent" });
    expect(res.status).toBe(200);

    const log = await waitForLog({ entity: "issue", entityId: issueId, action: "update" });
    expect(log).not.toBeNull();
    expect((log!.changes as any).priority?.para).toBe("urgent");
  });

  it("deleting the request generates a deletion record", async () => {
    const res = await admin.post(issuesUrl(), { name: "Chamado para excluir" });
    const alvo = ((await res.json()) as any).id;
    expect((await admin.delete(`${issuesUrl()}${alvo}/`)).status).toBe(204);

    const log = await waitForLog({ entity: "issue", entityId: alvo, action: "delete" });
    expect(log).not.toBeNull();
  });

  describe("screen event records (printing)", () => {
    it("accepts printing and records the authenticated actor", async () => {
      const res = await membro.post(auditUrl(), {
        action: "print",
        entity: "issue",
        entity_id: issueId,
        metadata: { tela: "detalhe-do-chamado" },
      });
      expect(res.status).toBe(201);

      const log = await waitForLog({ entity: "issue", entityId: issueId, action: "print" });
      expect(log).not.toBeNull();
      expect(log!.actorId).toBe(membroId);
      expect((log!.metadata as any).origem).toBe("web");
      expect((log!.metadata as any).tela).toBe("detalhe-do-chamado");
    });

    it("rejects an action outside the vocabulary allowed to the client", async () => {
      const res = await membro.post(auditUrl(), { action: "delete", entity: "issue", entity_id: issueId });
      expect(res.status).toBe(400);
    });

    it("rejects an unknown entity", async () => {
      const res = await membro.post(auditUrl(), { action: "print", entity: "planilha_secreta", entity_id: issueId });
      expect(res.status).toBe(400);
    });

    it("requires entity_id", async () => {
      const res = await membro.post(auditUrl(), { action: "print", entity: "issue" });
      expect(res.status).toBe(400);
    });

    it("the actor comes from the token, not from the request body", async () => {
      const res = await membro.post(auditUrl(), {
        action: "export",
        entity: "report",
        entity_id: projectId,
        actor_id: adminId,
        actor_email: "audit-admin@plane.test",
      });
      expect(res.status).toBe(201);
      const log = await waitForLog({ entity: "report", entityId: projectId, action: "export" });
      expect(log!.actorId).toBe(membroId);
      expect(log!.actorEmail).toBe("audit-membro@plane.test");
    });
  });

  describe("query", () => {
    it("administrator lists the whole trail, paginated", async () => {
      const res = await admin.get(auditUrl());
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.results).toBeInstanceOf(Array);
      expect(data.total_count).toBeGreaterThan(0);
      expect(data.results[0].entity_id).toBeDefined();
      expect(data.results[0].actor_email).toBeDefined();
    });

    it("a regular member does not access third parties' trail", async () => {
      const res = await membro.get(auditUrl());
      expect(res.status).toBe(403);
    });

    it("filters by entity and by action", async () => {
      const porEntidade = (await (await admin.get(`${auditUrl()}?entity=comment`)).json()) as any;
      expect(porEntidade.results.every((l: any) => l.entity === "comment")).toBe(true);

      const porAcao = (await (await admin.get(`${auditUrl()}?action=view`)).json()) as any;
      expect(porAcao.results.every((l: any) => l.action === "view")).toBe(true);
      expect(porAcao.total_count).toBeGreaterThan(0);
    });

    it("filters by several actions at once", async () => {
      const res = (await (await admin.get(`${auditUrl()}?action=create,delete`)).json()) as any;
      expect(res.results.every((l: any) => ["create", "delete"].includes(l.action))).toBe(true);
    });

    it("filters by actor and by specific record", async () => {
      const porAtor = (await (await admin.get(`${auditUrl()}?actor_id=${membroId}`)).json()) as any;
      expect(porAtor.results.every((l: any) => l.actor_id === membroId)).toBe(true);

      const porRegistro = (await (await admin.get(`${auditUrl()}?entity_id=${issueId}`)).json()) as any;
      expect(porRegistro.results.every((l: any) => l.entity_id === issueId)).toBe(true);
    });

    it("filters by period", async () => {
      const futuro = new Date(Date.now() + 86400000).toISOString();
      const vazio = (await (await admin.get(`${auditUrl()}?date_from=${futuro}`)).json()) as any;
      expect(vazio.results).toHaveLength(0);
      expect(vazio.total_count).toBe(0);

      const passado = new Date(Date.now() - 86400000).toISOString();
      const cheio = (await (await admin.get(`${auditUrl()}?date_from=${passado}`)).json()) as any;
      expect(cheio.total_count).toBeGreaterThan(0);
    });

    it("the data subject queries their own accesses without being an administrator", async () => {
      const res = await membro.get(`${auditUrl()}me/`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.results.length).toBeGreaterThan(0);
      expect(data.results.every((l: any) => l.actor_id === membroId)).toBe(true);
    });

    it("CSV export is restricted to administrator and becomes a record", async () => {
      const negado = await membro.get(`${auditUrl()}export/`);
      expect(negado.status).toBe(403);

      const res = await admin.get(`${auditUrl()}export/`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
      const csv = await res.text();
      expect(csv.split("\n")[0]).toContain("ator_email");
      expect(csv.split("\n").length).toBeGreaterThan(1);

      const log = await waitForLog({ entity: "audit_log", action: "export" });
      expect(log).not.toBeNull();
    });

    it("does not leak another workspace's trail", async () => {
      const outroDono = await createUser({ email: "audit-outro@plane.test" });
      const outroWs = await createWorkspace(outroDono.id);
      const outroClient = apiClient((await createApiToken(outroDono.id)).token);

      const res = await outroClient.get(`/workspaces/${outroWs.slug}/audit-logs/`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.total_count).toBe(0);
    });

    it("each row brings the resolved record, with a readable label and the route that opens it", async () => {
      const res = await admin.get(`${auditUrl()}?entity_id=${issueId}&action=view`);
      const data = (await res.json()) as any;
      const linha = data.results[0];
      expect(linha.registro.tipo).toBe("issue");
      expect(linha.registro.id).toBe(issueId);
      expect(linha.registro.rotulo).toContain("Chamado auditado");
      expect(linha.registro.caminho).toBe(`/${wsSlug}/projects/${projectId}/issues/${issueId}`);
    });

    it("a deleted record remains readable, but without a link to open", async () => {
      const criado = await admin.post(issuesUrl(), { name: "Chamado que some" });
      const alvo = ((await criado.json()) as any).id;
      expect((await admin.delete(`${issuesUrl()}${alvo}/`)).status).toBe(204);
      await waitForLog({ entity: "issue", entityId: alvo, action: "delete" });

      const data = (await (await admin.get(`${auditUrl()}?entity_id=${alvo}`)).json()) as any;
      expect(data.results.length).toBeGreaterThan(0);
      for (const linha of data.results) {
        expect(linha.registro.caminho).toBeNull();
        expect(linha.registro.rotulo).toContain("(removed)");
      }
    });

    it("the data subject also receives the resolved record in their own accesses", async () => {
      const data = (await (await membro.get(`${auditUrl()}me/`)).json()) as any;
      expect(data.results.every((l: any) => typeof l.registro?.rotulo === "string")).toBe(true);
    });

    it("the CSV gains the record label column", async () => {
      const csv = await (await admin.get(`${auditUrl()}export/?entity_id=${issueId}`)).text();
      const [cabecalho, ...linhas] = csv.split("\n");
      expect(cabecalho!.split(",")).toContain("registro");
      expect(linhas.some((l) => l.includes("Chamado auditado"))).toBe(true);
    });

    it("without authentication there is no trail", async () => {
      const res = await fetch(`${process.env.API_BASE_URL ?? "http://localhost:8011"}/api/v1${auditUrl()}`);
      expect(res.status).toBe(401);
    });
  });
});
