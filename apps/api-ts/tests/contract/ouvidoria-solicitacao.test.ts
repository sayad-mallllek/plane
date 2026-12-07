/**
 * Request from the ombudsman (new intranet 3 tests, 19/11/2026): whoever has
 * `ouvidoria.criar_solicitacao` (by default, whoever reads the ombudsman)
 * creates the request and assigns someone from Service. It is born In service
 * and can become a ticket (forward) or die there (close); the ombudsman shows
 * the whole process.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createEntity,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

let wsId: string;
let slug: string;
let projetoId: string;
let entidadeId: string;
let gestor: ReturnType<typeof apiClient>;
let atendente: { user: { id: string }; api: ReturnType<typeof apiClient> };
let ti: { user: { id: string }; api: ReturnType<typeof apiClient> };

const createPessoa = async (key: string) => {
  const user = await createUser();
  const funcao = await prisma.workflowRole.findFirstOrThrow({ where: { workspaceId: wsId, key, deletedAt: null } });
  await prisma.workspaceMember.create({
    data: { workspaceId: wsId, memberId: user.id, role: funcao.level, workflowRoleId: funcao.id, isActive: true },
  });
  await prisma.projectMember.create({
    data: { projectId: projetoId, workspaceId: wsId, memberId: user.id, role: funcao.level, workflowRoleId: funcao.id },
  });
  return { user, api: apiClient((await createApiToken(user.id)).token) };
};

const createOuvidoria = () =>
  prisma.ouvidoria.create({
    data: {
      workspaceId: wsId,
      kind: "reclamacao",
      name: "Fulano",
      message: "A guia sai zerada.",
      entityId: entidadeId,
    },
  });

const criar = (api: ReturnType<typeof apiClient>, ouvidoriaId: string, corpo: Record<string, unknown>) =>
  api.post(`/workspaces/${slug}/ouvidoria/${ouvidoriaId}/solicitacao/`, corpo);

const readOuvidoria = async (id: string) => {
  const res = await gestor.get(`/workspaces/${slug}/ouvidoria/`);
  return ((await res.json()) as { results: any[] }).results.find((o) => o.id === id);
};

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  slug = ws.slug;
  await seedWorkflowRoles(prisma, ws.id);
  projetoId = (await createProject(ws.id, dono.id, { name: "SIART", identifier: "SIART" })).id;
  entidadeId = (await createEntity(ws.id, { name: "Prefeitura de Teste" })).id;
  gestor = apiClient((await createMemberWithToken(ws.id, 18, projetoId, 18)).token);
  atendente = await createPessoa("atendimento");
  ti = await createPessoa("ti");
  await prisma.workspaceMember.updateMany({
    where: { workspaceId: wsId, memberId: ti.user.id },
    data: { revokedActions: ["intake.create"] },
  });
}, 60_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Request from the ombudsman", () => {
  it("whoever lacks the action cannot create", async () => {
    const ouvidoria = await createOuvidoria();
    const res = await criar(atendente.api, ouvidoria.id, { project_id: projetoId, atendente_id: atendente.user.id });
    expect(res.status).toBe(403);
  });

  it("creates In service, with the assignee responsible and notified, and links it to the ombudsman", async () => {
    const ouvidoria = await createOuvidoria();
    const res = await criar(gestor, ouvidoria.id, { project_id: projetoId, atendente_id: atendente.user.id });
    expect(res.status).toBe(201);
    const { issue_id } = (await res.json()) as { issue_id: string };

    const solicitacao = await prisma.intakeIssue.findFirstOrThrow({ where: { issueId: issue_id } });
    expect(solicitacao.status).toBe(-3);
    const chamado = await prisma.issue.findUniqueOrThrow({ where: { id: issue_id } });
    expect(chamado.entityId).toBe(entidadeId);
    expect(chamado.descriptionStripped).toContain("A guia sai zerada.");
    const responsaveis = await prisma.issueAssignee.findMany({ where: { issueId: issue_id, deletedAt: null } });
    expect(responsaveis.map((r) => r.assigneeId)).toEqual([atendente.user.id]);
    const aviso = await prisma.notification.findFirst({ where: { issueId: issue_id, receiverId: atendente.user.id } });
    expect(aviso?.title).toBe("New request in service");

    const lida = await readOuvidoria(ouvidoria.id);
    expect(lida.solicitacao).toMatchObject({ issue_id, situacao: "In service", atendente: atendente.user.id });
  });

  it("a service agent without intake.create cannot be assigned: the error comes back in the field", async () => {
    const ouvidoria = await createOuvidoria();
    const res = await criar(gestor, ouvidoria.id, { project_id: projetoId, atendente_id: ti.user.id });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors.map((e: any) => e.path)).toEqual(["atendente_id"]);
  });

  it("the service agent list brings those who can open a request, not those who cannot", async () => {
    const res = await gestor.get(`/workspaces/${slug}/atendentes/`);
    expect(res.status).toBe(200);
    const ids = ((await res.json()) as { id: string; display_name: string }[]).map((p) => p.id);
    expect(ids).toContain(atendente.user.id);
    expect(ids).not.toContain(ti.user.id);
  });

  it("an ombudsman entry has only one request", async () => {
    const ouvidoria = await createOuvidoria();
    expect((await criar(gestor, ouvidoria.id, { project_id: projetoId, atendente_id: atendente.user.id })).status).toBe(
      201
    );
    expect((await criar(gestor, ouvidoria.id, { project_id: projetoId, atendente_id: atendente.user.id })).status).toBe(
      409
    );
  });

  it("the process appears in the ombudsman: forwarded becomes pending in triage", async () => {
    const ouvidoria = await createOuvidoria();
    const { issue_id } = (await (
      await criar(gestor, ouvidoria.id, { project_id: projetoId, atendente_id: atendente.user.id })
    ).json()) as { issue_id: string };
    await atendente.api.post(`/workspaces/${slug}/projects/${projetoId}/inbox-issues/${issue_id}/encaminhar/`, {});
    const lida = await readOuvidoria(ouvidoria.id);
    expect(lida.solicitacao.situacao).toBe("Pending");
    expect(lida.solicitacao.processo.map((p: any) => p.evento)).toEqual([
      "Request created",
      "Forwarded to triage",
    ]);
  });
});
