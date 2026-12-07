/**
 * Request returned to Quality (23/11/2026): reopened after a refusal or
 * "Não atendido" after being completed. It comes back with high priority (urgent
 * stays urgent), marked as returned while it waits for triage, and comes first
 * in the list. The mark goes away when Quality decides again.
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

type Pessoa = { user: { id: string }; api: ReturnType<typeof apiClient> };

let base: string;
let wsId: string;
let wsSlug: string;
let concluido: string;
let qualidade: Pessoa;
let atendente: Pessoa;

const MOTIVO_HTML = "<p>O cliente <strong>não aceitou</strong> a recusa.</p><script>alert(1)</script>";

const createPessoa = async (projectId: string, key: string): Promise<Pessoa> => {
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
      await atendente.api.post(`${base}/inbox-issues/`, await buildPedidoDeSolicitacao(wsId, { name }))
    ).json()) as { id: string }
  ).id;

const openRecusada = async (name: string) => {
  const id = await openSolicitacao(name);
  const res = await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: -1, motivo_html: MOTIVO_HTML });
  expect(res.status).toBe(200);
  return id;
};

const reabrir = (api: ReturnType<typeof apiClient>, id: string, motivo_html?: string) =>
  api.post(`${base}/inbox-issues/${id}/reabrir/`, motivo_html === undefined ? {} : { motivo_html });

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  await seedWorkflowRoles(prisma, ws.id);
  const sistema = await createProject(ws.id, dono.id);
  await Promise.all([
    createState(sistema.id, ws.id, { name: "Em Análise", group: "started" }),
    createState(sistema.id, ws.id, { name: "Cancelado", group: "cancelled" }),
  ]);
  concluido = (await createState(sistema.id, ws.id, { name: "Concluído", group: "completed" })).id;
  base = `/workspaces/${ws.slug}/projects/${sistema.id}`;
  wsSlug = ws.slug;
  qualidade = await createPessoa(sistema.id, "qualidade");
  atendente = await createPessoa(sistema.id, "atendimento");
}, 60_000);

afterAll(async () => {
  await prisma.$disconnect();
});

type Lida = { id: string; issue: { id: string; is_devolvido?: boolean; priority?: string } };

const readSolicitacao = async (id: string) =>
  (await (await qualidade.api.get(`${base}/inbox-issues/${id}/`)).json()) as Lida;

const readPendentes = async () =>
  ((await (await qualidade.api.get(`${base}/inbox-issues/?status=-2`)).json()) as { results: Lida[] }).results.map(
    (r) => r.issue.id
  );

const readGlobaisPendentes = async () =>
  (
    (await (await qualidade.api.get(`/workspaces/${wsSlug}/global-intake-issues/?status=-2`)).json()) as {
      results: Lida[];
    }
  ).results.map((r) => ({ id: r.issue.id, devolvido: r.issue.is_devolvido }));

describe("request returned to Quality", () => {
  it("reopen: high priority, marked as returned and first in the list", async () => {
    const id = await openRecusada("Devolvida reaberta");
    const maisNova = await openSolicitacao("Pendente mais nova");
    await reabrir(atendente.api, id, "<p>Cliente não aceitou a recusa.</p>");
    const { issue } = await readSolicitacao(id);
    expect(issue.priority).toBe("high");
    expect(issue.is_devolvido).toBe(true);
    const pendentes = await readPendentes();
    expect(pendentes[0]).toBe(id);
    expect(pendentes).toContain(maisNova);
    expect((await readGlobaisPendentes())[0]).toEqual({ id, devolvido: true });
  });

  it("Não atendido: also comes back high and returned", async () => {
    const id = await openSolicitacao("Devolvida não atendida");
    await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 });
    await prisma.issue.update({ where: { id }, data: { stateId: concluido } });
    const res = await atendente.api.post(`${base}/inbox-issues/${id}/nao-atendido/`, {
      motivo_html: "<p>A guia continua zerada.</p>",
    });
    expect(res.status).toBe(200);
    const { issue } = await readSolicitacao(id);
    expect(issue.priority).toBe("high");
    expect(issue.is_devolvido).toBe(true);
  });

  it("urgent stays urgent", async () => {
    const id = await openRecusada("Devolvida urgente");
    await prisma.issue.update({ where: { id }, data: { priority: "urgent" } });
    await reabrir(atendente.api, id, "<p>Cliente parado de novo.</p>");
    expect((await readSolicitacao(id)).issue.priority).toBe("urgent");
  });

  it("when Quality decides again, it is no longer returned", async () => {
    const id = await openRecusada("Devolvida e aceita");
    await reabrir(atendente.api, id, "<p>Cliente insiste no ajuste.</p>");
    expect((await qualidade.api.patch(`${base}/inbox-issues/${id}/`, { status: 1 })).status).toBe(200);
    expect((await readSolicitacao(id)).issue.is_devolvido).toBe(false);
    const chamado = await (await qualidade.api.get(`${base}/issues/${id}/`)).json();
    expect((chamado as { is_devolvido?: boolean }).is_devolvido).toBe(false);
  });

  it("the returned ticket also carries the mark, for the outline on the board", async () => {
    const id = await openRecusada("Devolvida no quadro");
    await reabrir(atendente.api, id, "<p>Cliente pediu de novo.</p>");
    const chamado = (await (await qualidade.api.get(`${base}/issues/${id}/`)).json()) as { is_devolvido?: boolean };
    expect(chamado.is_devolvido).toBe(true);
  });
});
