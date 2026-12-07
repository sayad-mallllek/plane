/**
 * Mandatory comment before changing the request stage.
 *
 * The product owner asked that nobody move a request without leaving a record
 * of why. It is not a modal: the person only needs to have commented on the request AFTER
 * the last stage change (or creation). The rule applies to whoever is
 * logged in; a script with an API key, acceptance in triage and whoever only creates the request
 * remain free.
 *
 * Whoever moves here is the admin, and the obligation is the action `issue.require_comment_to_move`,
 * which comes checked for all roles. Checking and unchecking per role and per
 * person: `permissao-comentar-antes-de-mover.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { setPassword, signIn, withBearer } from "@tests/helpers/session";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

const ERRO = { path: "state_id", message: "Comment on the ticket before changing the stage." };

describe("Comment before moving the request", () => {
  let jwt: string;
  let script: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projectId: string;
  const etapa: Record<string, string> = {};

  const base = () => `/api/v1/workspaces/${wsSlug}/projects/${projectId}`;
  const enviar = (metodo: string, caminho: string, corpo: unknown) =>
    withBearer(jwt, `${base()}${caminho}`, { method: metodo, body: JSON.stringify(corpo) });
  const mover = (issueId: string, nome: string) => enviar("PATCH", `/issues/${issueId}/`, { state_id: etapa[nome] });
  const comentar = (issueId: string) =>
    enviar("POST", `/issues/${issueId}/comments/`, { comment_html: "<p>Analisado, segue para a próxima etapa.</p>" });
  const criarChamado = async (nome: string) => {
    const res = await enviar("POST", "/issues/", { name: nome });
    expect(res.status).toBe(201);
    return ((await res.json()) as any).id as string;
  };

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "dono-mover@plane.test" });
    await setPassword(dono.id);
    const ws = await createWorkspace(dono.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    projectId = (await createProject(ws.id, dono.id)).id;
    const estados = await prisma.state.findMany({ where: { projectId, deletedAt: null } });
    for (const e of estados) etapa[e.name] = e.id;
    jwt = await signIn("dono-mover@plane.test");
    script = apiClient((await createApiToken(dono.id)).token);
  });

  afterAll(() => cleanDb());

  it("moving without commenting is rejected with the error on the stage field", async () => {
    const id = await criarChamado("Sem comentário");
    const res = await mover(id, "Todo");
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as any;
    expect(corpo.detail).toBe(ERRO.message);
    expect(corpo.errors).toEqual([ERRO]);

    const chamado = await prisma.issue.findFirstOrThrow({ where: { id }, select: { stateId: true } });
    expect(chamado.stateId).toBe(etapa.Backlog!);
  });

  it("commenting and moving passes; moving again without commenting is rejected again", async () => {
    const id = await criarChamado("Com comentário");
    expect((await comentar(id)).status).toBe(201);
    expect((await mover(id, "Todo")).status).toBe(200);

    const denovo = await mover(id, "In Progress");
    expect(denovo.status).toBe(400);
    expect(((await denovo.json()) as any).errors).toEqual([ERRO]);

    expect((await comentar(id)).status).toBe(201);
    expect((await mover(id, "In Progress")).status).toBe(200);
  });

  it("editing the request without changing the stage does not require a comment", async () => {
    const id = await criarChamado("Só edição");
    const res = await enviar("PATCH", `/issues/${id}/`, { name: "Só edição (revisado)", state_id: etapa.Backlog });
    expect(res.status).toBe(200);
  });

  it("creating the request already in a stage does not require a comment", async () => {
    const res = await enviar("POST", "/issues/", { name: "Criado em andamento", state_id: etapa["In Progress"] });
    expect(res.status).toBe(201);
  });

  it("completing from the home follows the same rule", async () => {
    const id = await criarChamado("Concluir pela home");
    expect((await mover(id, "Done")).status).toBe(400);
    await comentar(id);
    expect((await mover(id, "Done")).status).toBe(200);
  });

  it("a script with an API key moves without a comment", async () => {
    const id = await criarChamado("Movido por script");
    const res = await script.patch(`/workspaces/${wsSlug}/projects/${projectId}/issues/${id}/`, {
      state_id: etapa.Todo,
    });
    expect(res.status).toBe(200);
  });

  it("bulk action rejects if any request was not commented", async () => {
    const comentado = await criarChamado("Lote comentado");
    const calado = await criarChamado("Lote sem comentário");
    await comentar(comentado);

    const lote = (issueIds: string[]) =>
      enviar("POST", "/issues/bulk-update/", { issue_ids: issueIds, state: etapa.Todo });

    const recusado = await lote([comentado, calado]);
    expect(recusado.status).toBe(400);
    expect(((await recusado.json()) as any).errors).toEqual([ERRO]);

    await comentar(calado);
    expect((await lote([comentado, calado])).status).toBe(200);
  });

  it("accepting the request in triage still passes without a comment", async () => {
    const { issue } = await createIntakeIssue(projectId, wsId, { status: -2 });
    const res = await withBearer(jwt, `/api/v1/workspaces/${wsSlug}/projects/${projectId}/inbox-issues/${issue.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ status: 1 }),
    });
    expect(res.status).toBe(200);
  });
});
