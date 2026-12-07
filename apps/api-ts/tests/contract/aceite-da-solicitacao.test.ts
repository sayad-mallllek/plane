/**
 * Accepting the request adds whoever accepted among the assignees (tests for the
 * new intranet 3, 18/11/2026): the issue went to Em Análise with only the agent
 * who opened it, so it was impossible to tell which Qualidade person was
 * analyzing it. The agent remains an assignee (product owner's request).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  buildPedidoDeSolicitacao,
  createApiToken,
  createProject,
  createState,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

let base: string;
let wsId: string;
let qualidade: { user: { id: string }; api: ReturnType<typeof apiClient> };
let atendimento: { user: { id: string }; api: ReturnType<typeof apiClient> };

const createPessoa = async (projectId: string, key: string) => {
  const user = await createUser();
  const funcao = await prisma.workflowRole.findFirstOrThrow({ where: { workspaceId: wsId, key, deletedAt: null } });
  await prisma.workspaceMember.create({
    data: { workspaceId: wsId, memberId: user.id, role: funcao.level, workflowRoleId: funcao.id, isActive: true },
  });
  await prisma.projectMember.create({
    data: { projectId, workspaceId: wsId, memberId: user.id, role: funcao.level, workflowRoleId: funcao.id },
  });
  return { user, api: apiClient((await createApiToken(user.id)).token) };
};

const openSolicitacao = async (name: string) =>
  (
    (await (
      await atendimento.api.post(`${base}/inbox-issues/`, await buildPedidoDeSolicitacao(wsId, { name }))
    ).json()) as { id: string }
  ).id;

const readResponsaveis = async (issueId: string) =>
  (await prisma.issueAssignee.findMany({ where: { issueId, deletedAt: null } })).map((a) => a.assigneeId).sort();

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  await seedWorkflowRoles(prisma, ws.id);
  const sistema = await createProject(ws.id, dono.id);
  await createState(sistema.id, ws.id, { name: "Em Análise", group: "started" });
  base = `/workspaces/${ws.slug}/projects/${sistema.id}`;
  qualidade = await createPessoa(sistema.id, "qualidade");
  atendimento = await createPessoa(sistema.id, "atendimento");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("request acceptance", () => {
  it("whoever accepted becomes an assignee, along with the agent", async () => {
    const id = await openSolicitacao("Folha não fecha");
    const antes = await readResponsaveis(id);
    expect((await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 })).status).toBe(200);
    expect(await readResponsaveis(id)).toEqual([...new Set([...antes, qualidade.user.id])].sort());
  });

  it("the acceptance response already carries the assignees, so the screen can render without reloading", async () => {
    const id = await openSolicitacao("Empenho travado");
    const res = await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 });
    const corpo = (await res.json()) as { issue: { assignee_ids: string[] } };
    expect(corpo.issue.assignee_ids.sort()).toEqual(await readResponsaveis(id));
    expect(corpo.issue.assignee_ids).toContain(qualidade.user.id);
  });

  it("accepting again does not duplicate the assignee", async () => {
    const id = await openSolicitacao("Guia não emite");
    await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 });
    await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 });
    const linhas = await prisma.issueAssignee.findMany({
      where: { issueId: id, assigneeId: qualidade.user.id, deletedAt: null },
    });
    expect(linhas).toHaveLength(1);
  });

  it("snoozing does not change the assignees", async () => {
    const id = await openSolicitacao("Relatório lento");
    const antes = await readResponsaveis(id);
    const amanha = new Date(Date.now() + 86_400_000).toISOString();
    expect((await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 0, snoozed_till: amanha })).status).toBe(
      200
    );
    expect(await readResponsaveis(id)).toEqual(antes);
  });
});
