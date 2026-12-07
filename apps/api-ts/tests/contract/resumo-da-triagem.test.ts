/**
 * `GET /workspaces/:slug/global-intake-issues/resumo/`
 * `POST /workspaces/:slug/global-intake-issues/:issue_id/visto/`
 *
 * The number in the Solicitação/Triagem menu: requests that the person
 * THEMSELVES opened, already resolved (fulfilled, or accepted with the ticket
 * completed) and that they have not seen yet. Opening the resolved request marks
 * it as seen (only by whoever opened it); a request that opens again loses the
 * seen mark, and the next completion counts again. It applies to whoever opened
 * it even without participating in the system.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Cliente = ReturnType<typeof apiClient>;

let admin: Cliente;
let atendente: Cliente;
let colega: Cliente;
let wsSlug: string;
let projetoId: string;
let concluido: string;
let emCurso: string;
let pedidoId: string;

const readResumo = async (cliente: Cliente) => {
  const res = await cliente.get(`/workspaces/${wsSlug}/global-intake-issues/resumo/`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { resolvidas_nao_vistas: number }).resolvidas_nao_vistas;
};

const markVisto = (cliente: Cliente, issueId: string) =>
  cliente.post(`/workspaces/${wsSlug}/global-intake-issues/${issueId}/visto/`, {});

const moveChamado = async (issueId: string, stateId: string) => {
  const res = await admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issueId}/`, { state: stateId });
  expect(res.status).toBe(200);
};

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  projetoId = (await createProject(ws.id, dono.id)).id;
  const estados = await prisma.state.findMany({ where: { projectId: projetoId, deletedAt: null } });
  concluido = estados.find((e) => e.group === "completed")!.id;
  emCurso = estados.find((e) => e.group === "started")!.id;

  // Service agent with no link to the system: opens a request, does not participate in it.
  const daAtendente = await createMemberWithToken(ws.id, 15);
  atendente = apiClient(daAtendente.token);
  const doColega = await createMemberWithToken(ws.id, 15);
  colega = apiClient(doColega.token);

  const abertaPor = (createdById: string, status: number, stateId?: string) =>
    createIntakeIssue(projetoId, ws.id, { status, createdById, ...(stateId ? { stateId } : {}) });

  pedidoId = (await abertaPor(daAtendente.user.id, 1, emCurso)).issue.id;
  await abertaPor(daAtendente.user.id, -2);
  await abertaPor(doColega.user.id, 3, concluido);
  const apagada = await abertaPor(daAtendente.user.id, 3, concluido);
  await prisma.intakeIssue.update({ where: { id: apagada.link.id }, data: { deletedAt: new Date() } });
});

describe("triage summary: resolved ones the opener has not seen yet", () => {
  it("opening the still-in-progress request marks nothing", async () => {
    expect((await markVisto(atendente, pedidoId)).status).toBe(200);
    expect(await readResumo(atendente)).toBe(0);
  });

  it("completing the ticket counts 1 for whoever opened it", async () => {
    await moveChamado(pedidoId, concluido);
    expect(await readResumo(atendente)).toBe(1);
  });

  it("does not count what another person opened", async () => {
    expect(await readResumo(colega)).toBe(1);
  });

  it("another person opening the request: 403 and the number stays", async () => {
    expect((await markVisto(colega, pedidoId)).status).toBe(403);
    expect(await readResumo(atendente)).toBe(1);
  });

  it("whoever opened it sees the resolved request: the number drops right away", async () => {
    const res = await markVisto(atendente, pedidoId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resolvidas_nao_vistas: 0 });
    expect(await readResumo(atendente)).toBe(0);
  });

  it("marking again changes nothing", async () => {
    const res = await markVisto(atendente, pedidoId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resolvidas_nao_vistas: 0 });
  });

  it("reopening and completing again counts once more", async () => {
    await moveChamado(pedidoId, emCurso);
    expect(await readResumo(atendente)).toBe(0);
    await moveChamado(pedidoId, concluido);
    expect(await readResumo(atendente)).toBe(1);
  });

  it("a ticket that did not come from a request: 404", async () => {
    const res = await markVisto(atendente, "00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(404);
  });

  it("someone outside the workspace cannot read the summary", async () => {
    const estranho = await createUser();
    const cliente = apiClient((await createApiToken(estranho.id)).token);
    const res = await cliente.get(`/workspaces/${wsSlug}/global-intake-issues/resumo/`);
    expect(res.status).toBe(403);
  });
});
