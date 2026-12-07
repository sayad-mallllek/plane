/**
 * Permissions v2 through the real API: action catalog, per-person exceptions,
 * ticket priority, system creation and technical visits through the matrix.
 * Requires an API running against the test database (API_BASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIssue,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

describe("permissions v2", () => {
  let slug: string;
  let wsId: string;
  let projectId: string;
  let issueId: string;
  let admin: ReturnType<typeof apiClient>;
  let gestor: ReturnType<typeof apiClient>;
  let ti: ReturnType<typeof apiClient>;
  let tiUserId: string;
  let guest: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    slug = ws.slug;
    wsId = ws.id;
    const project = await createProject(ws.id, owner.id);
    projectId = project.id;
    await seedWorkflowRoles(prisma, ws.id);
    admin = apiClient((await createApiToken(owner.id)).token);
    const g = await createMemberWithToken(ws.id, 18, projectId, 18);
    gestor = apiClient(g.token);
    const t = await createMemberWithToken(ws.id, 12, projectId, 12);
    ti = apiClient(t.token);
    tiUserId = t.user.id;
    const v = await createMemberWithToken(ws.id, 5, projectId, 5);
    guest = apiClient(v.token);
    await seedWorkflowRoles(prisma, ws.id);
    issueId = (await createIssue(projectId, ws.id, { priority: "none" } as any)).id;
  });

  afterAll(() => cleanDb());

  it("GET /roles/actions/ returns the catalog with label, group and scope", async () => {
    const res = await guest.get(`/workspaces/${slug}/roles/actions/`);
    expect(res.status).toBe(200);
    const acoes = (await res.json()) as any[];
    const prioridade = acoes.find((a) => a.key === "issue.priority");
    expect(prioridade).toMatchObject({ label: "Change the ticket priority", scope: "project" });
    expect(typeof prioridade.group).toBe("string");
  });

  it("GET /roles/me/ returns the caller's effective actions", async () => {
    const res = await ti.get(`/workspaces/${slug}/roles/me/`);
    expect(res.status).toBe(200);
    const me = (await res.json()) as any;
    expect(me.role.key).toBe("ti");
    expect(me.permissions).toContain("chat.atender");
    expect(me.permissions).not.toContain("issue.priority");
  });

  it("TI does not change priority; the Project Manager does", async () => {
    const url = `/workspaces/${slug}/projects/${projectId}/issues/${issueId}/`;
    expect((await ti.patch(url, { priority: "high" })).status).toBe(403);
    expect((await gestor.patch(url, { priority: "high" })).status).toBe(200);
  });

  it("TI can still edit the ticket when it does not touch priority", async () => {
    const url = `/workspaces/${slug}/projects/${projectId}/issues/${issueId}/`;
    expect((await ti.patch(url, { name: "Renomeado pelo TI", priority: "high" })).status).toBe(200);
  });

  it("a per-person grant unlocks priority for TI", async () => {
    const put = await admin.put(`/workspaces/${slug}/roles/members/${tiUserId}/`, {
      granted: ["issue.priority"],
      revoked: [],
    });
    expect(put.status).toBe(200);
    const url = `/workspaces/${slug}/projects/${projectId}/issues/${issueId}/`;
    expect((await ti.patch(url, { priority: "low" })).status).toBe(200);
  });

  it("lists each person's exceptions for whoever manages roles", async () => {
    const res = await admin.get(`/workspaces/${slug}/roles/members/`);
    expect(res.status).toBe(200);
    const pessoas = (await res.json()) as any[];
    const doTi = pessoas.find((p) => p.member_id === tiUserId);
    expect(doTi.granted).toEqual(["issue.priority"]);
    expect(doTi.role_name).toBe("TI");
  });

  it("an exception with a nonexistent action returns 400 with the field", async () => {
    const res = await admin.put(`/workspaces/${slug}/roles/members/${tiUserId}/`, {
      granted: ["nao.existe"],
      revoked: [],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.errors[0].path).toBe("granted[0]");
  });

  it("whoever does not manage roles cannot touch an exception", async () => {
    const res = await ti.put(`/workspaces/${slug}/roles/members/${tiUserId}/`, {
      granted: ["role.manage"],
      revoked: [],
    });
    expect(res.status).toBe(403);
  });

  it("creating a system requires the action, not just being in the workspace", async () => {
    const corpo = { name: "Sistema do visitante", identifier: "VIS" };
    expect((await guest.post(`/workspaces/${slug}/projects/`, corpo)).status).toBe(403);
    expect(
      (await admin.post(`/workspaces/${slug}/projects/`, { name: "Sistema novo", identifier: "NOVO" })).status
    ).toBe(201);
  });

  it("a visitor cannot record a technical visit", async () => {
    const res = await guest.post(`/workspaces/${slug}/technical-visits/`, { title: "Visita" });
    expect(res.status).toBe(403);
  });

  it("a new workspace is born with the 7 roles saved", async () => {
    const criado = await guest.post("/workspaces/", { name: "Espaço novo", slug: "espaco-novo-v2" });
    expect(criado.status).toBe(201);
    const res = await guest.get("/workspaces/espaco-novo-v2/roles/");
    expect(((await res.json()) as any[]).length).toBe(7);
  });

  it("a per-person denial removes from the Project Manager what the role would give", async () => {
    const gestorId = (await prisma.workspaceMember.findFirstOrThrow({ where: { workspaceId: wsId, role: 18 } }))
      .memberId;
    await admin.put(`/workspaces/${slug}/roles/members/${gestorId}/`, { granted: [], revoked: ["issue.priority"] });
    const url = `/workspaces/${slug}/projects/${projectId}/issues/${issueId}/`;
    expect((await gestor.patch(url, { priority: "urgent" })).status).toBe(403);
  });
});
