/**
 * Archive and restore a project (system).
 *
 * The "Arquivar projeto" menu already existed in the interface, but the backend did not have the
 * route: the button returned NOT_FOUND and the project stayed active. These tests
 * lock the contract of both routes and the side effect that Django also has
 * — archiving removes the project from favorites and makes it disappear from the selectors.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  addMember,
  apiClient,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

describe("TestProjectArchive", () => {
  let admin: ReturnType<typeof apiClient>;
  let leitor: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let ownerId: string;

  const novoProjeto = async (identifier: string) => (await createProject(wsId, ownerId, { identifier })).id;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser({ email: "arquivo-projeto-owner@plane.test" });
    ownerId = owner.id;
    admin = apiClient((await createApiToken(owner.id)).token);
    const ws = await createWorkspace(owner.id);
    wsSlug = ws.slug;
    wsId = ws.id;
  });

  afterAll(() => cleanDb());

  const arquivo = (projectId: string) => `/workspaces/${wsSlug}/projects/${projectId}/archive/`;
  const lista = () => `/workspaces/${wsSlug}/projects/`;
  const detalhes = () => `/workspaces/${wsSlug}/projects/details/`;

  const buscarNosDetalhes = async (projectId: string) => {
    const projetos = (await (await admin.get(detalhes())).json()) as any[];
    return projetos.find((p) => p.id === projectId);
  };

  it("archiving returns the date and stamps the project", async () => {
    const projectId = await novoProjeto("ARQ1");

    const res = await admin.post(arquivo(projectId), {});
    expect(res.status).toBe(200);
    const { archived_at } = (await res.json()) as any;
    expect(typeof archived_at).toBe("string");

    expect((await buscarNosDetalhes(projectId)).archived_at).toBe(archived_at);
  });

  it("the archived project leaves the selectors and remains in the details", async () => {
    const projectId = await novoProjeto("ARQ2");
    await admin.post(arquivo(projectId), {});

    const seletores = (await (await admin.get(lista())).json()) as any[];
    expect(seletores.some((p) => p.id === projectId)).toBe(false);

    // The archived screen feeds from /details/, so it MUST appear there.
    expect(await buscarNosDetalhes(projectId)).toBeDefined();
  });

  it("archiving removes the project from favorites", async () => {
    const projectId = await novoProjeto("ARQ3");
    const criado = await admin.post(`/workspaces/${wsSlug}/user-favorites/`, {
      entity_type: "project",
      entity_identifier: projectId,
      name: "Favorito que some",
    });
    expect(criado.status).toBe(201);

    await admin.post(arquivo(projectId), {});

    const favoritos = (await (await admin.get(`/workspaces/${wsSlug}/user-favorites/`)).json()) as any[];
    expect(favoritos.some((f) => f.entity_identifier === projectId)).toBe(false);
  });

  it("restoring returns 204 and clears the date", async () => {
    const projectId = await novoProjeto("ARQ4");
    await admin.post(arquivo(projectId), {});

    const res = await admin.delete(arquivo(projectId));
    expect(res.status).toBe(204);

    expect((await buscarNosDetalhes(projectId)).archived_at).toBeNull();
    const seletores = (await (await admin.get(lista())).json()) as any[];
    expect(seletores.some((p) => p.id === projectId)).toBe(true);
  });

  it("the archived project remains accessible by id (so it can be restored)", async () => {
    const projectId = await novoProjeto("ARQ5");
    await admin.post(arquivo(projectId), {});

    const res = await admin.get(`/workspaces/${wsSlug}/projects/${projectId}/`);
    expect(res.status).toBe(200);
    expect(typeof ((await res.json()) as any).archived_at).toBe("string");
  });

  it("a viewer does not archive or restore", async () => {
    const projectId = await novoProjeto("ARQ6");
    const visualizador = await createUser({ email: "arquivo-projeto-leitor@plane.test" });
    await addMember(wsId, visualizador.id, 5, projectId, 5);
    leitor = apiClient((await createApiToken(visualizador.id)).token);

    expect((await leitor.post(arquivo(projectId), {})).status).toBe(403);
    await admin.post(arquivo(projectId), {});
    expect((await leitor.delete(arquivo(projectId))).status).toBe(403);
  });

  it("nonexistent project returns 404, not 500", async () => {
    const res = await admin.post(arquivo("00000000-0000-0000-0000-000000000000"), {});
    expect(res.status).toBe(404);
  });

  it("a project from another workspace cannot be archived", async () => {
    const outroOwner = await createUser({ email: "arquivo-projeto-outro@plane.test" });
    const outraWs = await createWorkspace(outroOwner.id);
    const alheio = (await createProject(outraWs.id, outroOwner.id, { identifier: "ALHE" })).id;

    expect((await admin.post(arquivo(alheio), {})).status).toBe(404);
    expect(await prisma.project.findFirst({ where: { id: alheio, archivedAt: null } })).not.toBeNull();
  });
});
