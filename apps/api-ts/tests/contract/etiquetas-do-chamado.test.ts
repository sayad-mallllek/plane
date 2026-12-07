/**
 * Contract tests for the labels of a ticket (PATCH .../issues/:id/ with label_ids).
 *
 * Original defect: the route soft-deleted ALL issue_labels rows of the ticket
 * with the same timestamp and recreated the chosen ones. Since the unique key
 * is (issue_id, label_id, deleted_at), the second change collapsed two rows of
 * the same label into the same timestamp and Postgres returned
 * {"detail":"Registro já existe."} — locking the ticket for both adding and
 * removing.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import { createUser, createApiToken, createWorkspace, createProject, apiClient } from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";

describe("Ticket labels", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projectId: string;
  let userId: string;
  let etiquetas: Record<string, string> = {};

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    userId = user.id;
    const token = await createApiToken(userId);
    const ws = await createWorkspace(userId);
    wsSlug = ws.slug;
    const project = await createProject(ws.id, userId);
    projectId = project.id;
    client = apiClient(token.token);

    // The same three labels as the reported workspace.
    for (const nome of ["Correção", "Melhoria", "Projeto"]) {
      const res = await client.post(`/workspaces/${wsSlug}/projects/${projectId}/labels/`, {name: nome});
      etiquetas[nome] = ((await res.json()) as any).id;
    }
  });

  afterAll(() => cleanDb());

  const issuesUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/issues/`;

  async function criarChamado(name: string, labelIds: string[] = []) {
    const res = await client.post(issuesUrl(), {name, label_ids: labelIds});
    expect(res.status).toBe(201);
    return (await res.json()) as any;
  }

  async function aplicar(issueId: string, labelIds: string[]) {
    const res = await client.patch(`${issuesUrl()}${issueId}/`, {label_ids: labelIds});
    const corpo = (await res.json()) as any;
    return {status: res.status, corpo};
  }

  /** Rows in issue_labels, including the soft-deleted ones. */
  async function linhas(issueId: string) {
    return prismaReal().issueLabel.findMany({where: {issueId}, select: {labelId: true, deletedAt: true}});
  }

  const ordenado = (ids: string[]) => [...ids].sort();

  it("adds the third label one at a time without 'Registro já existe.'", async () => {
    const chamado = await criarChamado("Terceira etiqueta");
    const [correcao, melhoria, projeto] = [etiquetas["Correção"], etiquetas["Melhoria"], etiquetas["Projeto"]];

    const primeira = await aplicar(chamado.id, [correcao]);
    expect(primeira.status).toBe(200);
    expect(primeira.corpo.label_ids).toEqual([correcao]);

    const segunda = await aplicar(chamado.id, [correcao, melhoria]);
    expect(segunda.status).toBe(200);
    expect(ordenado(segunda.corpo.label_ids)).toEqual(ordenado([correcao, melhoria]));

    const terceira = await aplicar(chamado.id, [correcao, melhoria, projeto]);
    expect(terceira.status).toBe(200);
    expect(ordenado(terceira.corpo.label_ids)).toEqual(ordenado([correcao, melhoria, projeto]));
  });

  it("reported case: a ticket with two labels receives the third and can then remove", async () => {
    // State of the screenshot: "Projeto" and "Correção" already applied.
    const chamado = await criarChamado("Relato do dono do produto", [etiquetas["Projeto"], etiquetas["Correção"]]);
    // Any change before it, which is what left the residue in the table.
    expect((await aplicar(chamado.id, [etiquetas["Projeto"]])).status).toBe(200);
    expect((await aplicar(chamado.id, [etiquetas["Projeto"], etiquetas["Correção"]])).status).toBe(200);

    const terceira = await aplicar(chamado.id, [etiquetas["Projeto"], etiquetas["Correção"], etiquetas["Melhoria"]]);
    expect(terceira.status).toBe(200);
    expect(ordenado(terceira.corpo.label_ids)).toEqual(
      ordenado([etiquetas["Projeto"], etiquetas["Correção"], etiquetas["Melhoria"]]),
    );

    // And removing keeps working after that.
    const removida = await aplicar(chamado.id, [etiquetas["Projeto"], etiquetas["Correção"]]);
    expect(removida.status).toBe(200);
    expect(ordenado(removida.corpo.label_ids)).toEqual(ordenado([etiquetas["Projeto"], etiquetas["Correção"]]));
  });

  it("removes and re-adds the same label as many times as needed", async () => {
    const chamado = await criarChamado("Vai e volta", [etiquetas["Correção"]]);

    for (let volta = 0; volta < 3; volta++) {
      const semEtiqueta = await aplicar(chamado.id, []);
      expect(semEtiqueta.status).toBe(200);
      expect(semEtiqueta.corpo.label_ids).toEqual([]);

      const comEtiqueta = await aplicar(chamado.id, [etiquetas["Correção"]]);
      expect(comEtiqueta.status).toBe(200);
      expect(comEtiqueta.corpo.label_ids).toEqual([etiquetas["Correção"]]);
    }

    // The row is restored, not duplicated: a single row per label.
    expect(await linhas(chamado.id)).toHaveLength(1);
  });

  it("applying the same set twice gives the same result", async () => {
    const conjunto = [etiquetas["Correção"], etiquetas["Melhoria"]];
    const chamado = await criarChamado("Idempotente");

    const primeira = await aplicar(chamado.id, conjunto);
    const segunda = await aplicar(chamado.id, conjunto);
    expect(primeira.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect(ordenado(segunda.corpo.label_ids)).toEqual(ordenado(conjunto));
    expect(await linhas(chamado.id)).toHaveLength(2);

    // Repeated in the request body also does not duplicate.
    const repetida = await aplicar(chamado.id, [...conjunto, etiquetas["Correção"]]);
    expect(repetida.status).toBe(200);
    expect(ordenado(repetida.corpo.label_ids)).toEqual(ordenado(conjunto));
    expect(await linhas(chamado.id)).toHaveLength(2);
  });

  it("removes all labels", async () => {
    const todas = [etiquetas["Correção"], etiquetas["Melhoria"], etiquetas["Projeto"]];
    const chamado = await criarChamado("Zerar", todas);

    const zerado = await aplicar(chamado.id, []);
    expect(zerado.status).toBe(200);
    expect(zerado.corpo.label_ids).toEqual([]);

    // Clearing again is harmless.
    const denovo = await aplicar(chamado.id, []);
    expect(denovo.status).toBe(200);
    expect(denovo.corpo.label_ids).toEqual([]);

    const vivas = (await linhas(chamado.id)).filter((l) => l.deletedAt === null);
    expect(vivas).toHaveLength(0);
  });

  it("a ticket already stuck with a live row and a deleted row accepts labels again", async () => {
    // Reproduces by hand the residue that exists in production today: the same label
    // with one live row and one soft-deleted row.
    const chamado = await criarChamado("Travado", [etiquetas["Melhoria"], etiquetas["Projeto"]]);
    const ws = await prismaReal().workspace.findFirstOrThrow({where: {slug: wsSlug}, select: {id: true}});
    await prismaReal().issueLabel.create({
      data: {
        issueId: chamado.id,
        labelId: etiquetas["Melhoria"],
        workspaceId: ws.id,
        projectId,
        deletedAt: new Date("2026-08-12T20:33:11.096Z"),
      },
    });

    const terceira = await aplicar(chamado.id, [etiquetas["Melhoria"], etiquetas["Projeto"], etiquetas["Correção"]]);
    expect(terceira.status).toBe(200);
    expect(ordenado(terceira.corpo.label_ids)).toEqual(
      ordenado([etiquetas["Melhoria"], etiquetas["Projeto"], etiquetas["Correção"]]),
    );

    const removida = await aplicar(chamado.id, [etiquetas["Projeto"]]);
    expect(removida.status).toBe(200);
    expect(removida.corpo.label_ids).toEqual([etiquetas["Projeto"]]);
  });

  it("assignees follow the same rule and do not get stuck on the third change", async () => {
    const outro = await createUser();
    const maisUm = await createUser();
    const ws = await prismaReal().workspace.findFirstOrThrow({where: {slug: wsSlug}, select: {id: true}});
    for (const membro of [outro, maisUm]) {
      await prismaReal().workspaceMember.create({data: {workspaceId: ws.id, memberId: membro.id, role: 15, isActive: true}});
      await prismaReal().projectMember.create({data: {projectId, workspaceId: ws.id, memberId: membro.id, role: 15, isActive: true}});
    }
    const chamado = await criarChamado("Responsáveis");

    const trocas = [[userId], [userId, outro.id], [outro.id], [outro.id, maisUm.id], [userId, outro.id, maisUm.id]];
    for (const conjunto of trocas) {
      const res = await client.patch(`${issuesUrl()}${chamado.id}/`, {assignee_ids: conjunto});
      expect(res.status).toBe(200);
      const corpo = (await res.json()) as any;
      expect(ordenado(corpo.assignee_ids)).toEqual(ordenado(conjunto));
    }
  });
});
