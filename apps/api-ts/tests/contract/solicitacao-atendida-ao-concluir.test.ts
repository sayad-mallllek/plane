/**
 * The request follows the ticket, but whoever CLOSES it is support.
 *
 * New intranet tests 3 (19/11/2026): completing the ticket leaves the request
 * accepted, in the Concluído tab, waiting for support to say whether the client
 * was served (Atendido) or not (Não atendido, goes back to triage). Before,
 * completing already marked it as served.
 *
 * Triage and the ticket state were two separate trails: dragging the card to
 * "Concluído" on the board never touched the request status, which stayed
 * "Pendente" forever waiting for someone to click "Aceitar" and then
 * "Marcar como atendido". In practice nobody goes back there — the team works on
 * the board — so the queue of open requests only grew, with items whose work had
 * finished weeks earlier.
 *
 * Here the request follows the ticket: completed, served. And the way back
 * matters as much as the way in, because returning to "Em Teste" is routine.
 */
import { describe, it, expect, beforeAll } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import prisma from "@db";

const PENDENTE = -2;
const RECUSADA = -1;
const ADIADA = 0;
const ACEITA = 1;
const DUPLICADA = 2;
const ATENDIDA = 3;

describe("Request served on completing the ticket", () => {
  let admin: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projetoId: string;
  let concluido: string;
  let emTeste: string;
  let cancelado: string;
  let usuarioId: string;

  const statusDa = async (linkId: string) =>
    (await prisma.intakeIssue.findFirst({ where: { id: linkId }, select: { status: true } }))?.status;

  const mover = (issueId: string, stateId: string) =>
    admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issueId}/`, { state: stateId });

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser();
    usuarioId = dono.id;
    const token = await createApiToken(dono.id);
    admin = apiClient(token.token);
    const ws = await createWorkspace(dono.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const projeto = await createProject(ws.id, dono.id);
    projetoId = projeto.id;

    const estados = await prisma.state.findMany({ where: { projectId: projetoId, deletedAt: null } });
    concluido = estados.find((e) => e.group === "completed")!.id;
    cancelado = estados.find((e) => e.group === "cancelled")!.id;
    emTeste = estados.find((e) => e.group === "started")!.id;
  });

  it("completing the ticket leaves the request accepted, waiting for support to confirm", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: PENDENTE, createdById: usuarioId });
    expect(await statusDa(link.id)).toBe(PENDENTE);

    const res = await mover(issue.id, concluido);
    expect(res.status).toBe(200);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("a request already accepted stays accepted on completion", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("a postponed request becomes accepted on completion: the work is over", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: ADIADA, createdById: usuarioId });
    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("sending it back to Em Teste reopens the request as accepted, not as pending", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: PENDENTE, createdById: usuarioId });
    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(ACEITA);

    await mover(issue.id, emTeste);
    // Accepted, not pending: triage already happened, the work is underway.
    expect(await statusDa(link.id)).toBe(ACEITA);

    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("cancelling the ticket does NOT mark it as served — served is delivery, cancelled is not", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
    await mover(issue.id, cancelado);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("a refused request stays refused even if the ticket completes", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: RECUSADA, createdById: usuarioId });
    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(RECUSADA);
  });

  it("a request marked as duplicate stays a duplicate", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: DUPLICADA, createdById: usuarioId });
    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(DUPLICADA);
  });

  it("marking Atendido closes the request and records who confirmed and the last comment", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
    await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issue.id}/comments/`, {
      comment_html: "<p>Primeiro apontamento.</p>",
    });
    await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issue.id}/comments/`, {
      comment_html: "<p>Feito o ajuste no cálculo do rodapé.</p>",
    });

    await mover(issue.id, concluido);
    expect(await statusDa(link.id)).toBe(ACEITA);
    const atendido = await admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/inbox-issues/${issue.id}/`, {
      status: ATENDIDA,
    });
    expect(atendido.status).toBe(200);
    expect(await statusDa(link.id)).toBe(ATENDIDA);

    const marca = await prisma.issueActivity.findFirst({
      where: { issueId: issue.id, field: "solicitacao_atendida", deletedAt: null },
    });
    expect(marca).not.toBeNull();
    expect(marca!.actorId).toBe(usuarioId);
    // The last comment, not the first: it is the one that counts as how it was resolved.
    expect(marca!.newValue).toContain("Feito o ajuste");
    expect(marca!.newValue).not.toContain("Primeiro apontamento");
  });

  it("a ticket with no request at all completes normally", async () => {
    const criado = await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/`, {
      name: "Chamado nascido no quadro",
    });
    expect(criado.status).toBe(201);
    const { id } = (await criado.json()) as any;
    const res = await mover(id, concluido);
    expect(res.status).toBe(200);
    expect(await prisma.intakeIssue.count({ where: { issueId: id } })).toBe(0);
  });

  it("completing through triage does the same as completing through the board", async () => {
    const { issue, link } = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
    const res = await admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/intake-work-items/${issue.id}/`, {
      state: concluido,
    });
    expect(res.status).toBe(200);
    expect(await statusDa(link.id)).toBe(ACEITA);
  });

  it("bulk completion leaves the requests of the batch waiting for support", async () => {
    const a = await createIntakeIssue(projetoId, wsId, { status: PENDENTE, createdById: usuarioId });
    const b = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
    const res = await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/bulk-update/`, {
      issue_ids: [a.issue.id, b.issue.id],
      state: concluido,
    });
    expect(res.status).toBe(200);
    expect(await statusDa(a.link.id)).toBe(ACEITA);
    expect(await statusDa(b.link.id)).toBe(ACEITA);
  });

  /**
   * Deleting the ticket deleted only the ticket: the request stayed alive and
   * kept showing up as "Pendente" in a queue nobody can serve anymore, because
   * the ticket behind it no longer exists.
   */
  describe("a deleted ticket leaves no orphan request", () => {
    const listarTriagem = async () => {
      const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/inbox-issues/`);
      const corpo = (await res.json()) as any;
      return (corpo.results ?? corpo) as any[];
    };

    it("deleting the ticket takes the request out of the queue", async () => {
      const { issue } = await createIntakeIssue(projetoId, wsId, { status: PENDENTE, createdById: usuarioId });
      const antes = await listarTriagem();
      expect(antes.some((i) => i.issue?.id === issue.id)).toBe(true);

      const res = await admin.delete(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issue.id}`);
      expect([200, 204]).toContain(res.status);

      const depois = await listarTriagem();
      expect(depois.some((i) => i.issue?.id === issue.id)).toBe(false);
    });

    it("a request whose ticket was deleted from outside also leaves the queue", async () => {
      const { issue } = await createIntakeIssue(projetoId, wsId, { status: ACEITA, createdById: usuarioId });
      // Deletes only the ticket, leaving the link alive — the state old records
      // were left in before this fix.
      await prisma.issue.update({ where: { id: issue.id }, data: { deletedAt: new Date() } });

      const lista = await listarTriagem();
      expect(lista.some((i) => i.issue?.id === issue.id)).toBe(false);
    });
  });
});
