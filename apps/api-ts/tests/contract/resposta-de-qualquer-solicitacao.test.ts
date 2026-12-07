/**
 * Every request asks for a response on completion — not only the one that came from the portal.
 *
 * The first version only required it for the request born in the portal, because that was where the
 * customer was left without an answer. But whoever opens it through triage — the service desk
 * forwarding a phone request, someone from the team opening it through "Adicionar
 * chamado" — is in the same situation: they asked, waited, and the request closes in
 * silence. The origin of the request does not change the fact that there is someone on the other side.
 *
 * So the "answer" queue became the one of the REQUESTS (intake), and the
 * origin only decides WHERE the answer goes: the portal shows it on the customer's
 * account; the others notify whoever opened it.
 */
import { describe, it, expect, beforeAll } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  buildPedidoDeSolicitacao,
  createApiToken,
  createIntakeIssue,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import prisma from "@db";

describe("Answer any request on completion", () => {
  let admin: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projetoId: string;
  let concluido: string;
  let emTeste: string;
  let euId: string;
  let quemPediuId: string;

  const filaDeResposta = async () => {
    const res = await admin.get(`/workspaces/${wsSlug}/portal-answers/pending/`);
    return ((await res.json()) as any).results as any[];
  };

  const mover = (issueId: string, stateId: string) =>
    admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issueId}/`, { state: stateId });

  beforeAll(async () => {
    await cleanDb();
    const eu = await createUser();
    euId = eu.id;
    const token = await createApiToken(eu.id);
    admin = apiClient(token.token);
    const ws = await createWorkspace(eu.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const projeto = await createProject(ws.id, eu.id);
    projetoId = projeto.id;

    const quemPediu = await createUser();
    quemPediuId = quemPediu.id;
    await prisma.projectMember.create({
      data: { projectId: projetoId, workspaceId: ws.id, memberId: quemPediu.id, role: 15, isActive: true },
    });

    const estados = await prisma.state.findMany({ where: { projectId: projetoId, deletedAt: null } });
    concluido = estados.find((e) => e.group === "completed")!.id;
    emTeste = estados.find((e) => e.group === "started")!.id;
  });

  it("a request opened through triage enters the answer queue on completion", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, {
      name: "Servidor não emite a guia",
      source: "in-app",
      createdById: quemPediuId,
    });
    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(false);

    await mover(issue.id, concluido);
    const fila = await filaDeResposta();
    const meu = fila.find((p) => p.issue_id === issue.id);
    expect(meu).toBeDefined();
    expect(meu.titulo).toBe("Servidor não emite a guia");
  });

  it("the queue says where it came from, so the screen knows what to promise", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: quemPediuId });
    await mover(issue.id, concluido);
    const meu = (await filaDeResposta()).find((p) => p.issue_id === issue.id);
    expect(meu.origem).toBe("in-app");
  });

  it("answering stores the comment and removes it from the queue", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: quemPediuId });
    await mover(issue.id, concluido);

    const res = await admin.post(`/workspaces/${wsSlug}/portal-answers/${issue.id}/`, {
      resposta: "Ajustamos o cadastro do servidor. A guia já emite.",
    });
    expect(res.status).toBe(201);

    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(false);
    const comentario = await prisma.issueComment.findFirst({
      where: { issueId: issue.id, externalSource: "portal_resposta", deletedAt: null },
    });
    expect(comentario).not.toBeNull();
    expect(comentario!.commentStripped).toContain("A guia já emite");
  });

  it("whoever opened the request is notified of the answer", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: quemPediuId });
    await mover(issue.id, concluido);
    await admin.post(`/workspaces/${wsSlug}/portal-answers/${issue.id}/`, { resposta: "Resolvido." });

    const aviso = await prisma.notification.findFirst({
      where: { issueId: issue.id, receiverId: quemPediuId },
      orderBy: { createdAt: "desc" },
    });
    expect(aviso).not.toBeNull();
    expect(String(aviso!.title)).toMatch(/repl/i);
  });

  it("does not notify whoever answered themselves", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: euId });
    await mover(issue.id, concluido);
    await admin.post(`/workspaces/${wsSlug}/portal-answers/${issue.id}/`, { resposta: "Eu mesmo abri e resolvi." });

    const aviso = await prisma.notification.findFirst({
      where: { issueId: issue.id, receiverId: euId },
    });
    expect(aviso).toBeNull();
  });

  it("completing without answering still counts for any origin", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: quemPediuId });
    await mover(issue.id, concluido);
    const res = await admin.post(`/workspaces/${wsSlug}/portal-answers/${issue.id}/`, {
      pular: true,
      motivo: "Falei por telefone.",
    });
    expect(res.status).toBe(201);
    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(false);
  });

  it("returning to Em Teste and completing again requires it again", async () => {
    const { issue } = await createIntakeIssue(projetoId, wsId, { source: "in-app", createdById: quemPediuId });
    await mover(issue.id, concluido);
    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(true);

    await mover(issue.id, emTeste);
    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(false);

    await mover(issue.id, concluido);
    expect((await filaDeResposta()).some((p) => p.issue_id === issue.id)).toBe(true);
  });

  it("a request that came from no request at all remains out of the queue", async () => {
    const criado = await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/`, {
      name: "Chamado nascido no quadro",
    });
    const { id } = (await criado.json()) as any;
    await mover(id, concluido);
    expect((await filaDeResposta()).some((p) => p.issue_id === id)).toBe(false);

    const res = await admin.post(`/workspaces/${wsSlug}/portal-answers/${id}/`, { resposta: "oi" });
    expect(res.status).toBe(404);
  });

  it("a request opened through triage knows who asked, and the queue shows the name", async () => {
    const res = await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/inbox-issues/`, {
      issue: await buildPedidoDeSolicitacao(wsId, { name: "Pedido do atendimento por telefone" }),
    });
    expect(res.status).toBe(201);
    const corpo = (await res.json()) as any;
    const issueId = corpo.issue?.id ?? corpo.id;

    await mover(issueId, concluido);
    const meu = (await filaDeResposta()).find((p) => p.issue_id === issueId);
    expect(meu).toBeDefined();
    // Without the `createdById` stored on the request, the queue could only say
    // "Quem abriu a solicitação" and had no one to ring the bell for.
    expect(meu.cliente).not.toBe("Quem abriu a solicitação");
    expect(meu.origem).toBe("in-app");
  });
});
