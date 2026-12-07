/**
 * Favorite views of the project — /projects/{id}/user-favorite-views/.
 *
 * The star in the views list called these routes and received NOT_FOUND:
 * the favorite was never stored and the star reverted on its own on reload.
 * They write to the SAME table as the other favorites (entity_type = "view"), which
 * these tests also lock — otherwise the sidebar and the views screen
 * would show different lists.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import {
  addMember,
  apiClient,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

describe("TestFavoriteViews", () => {
  let client: ReturnType<typeof apiClient>;
  let outroMembro: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let ownerId: string;
  let projectId: string;
  let outroProjectId: string;

  const criarView = async (nome: string, projeto = projectId) => {
    const res = await client.post(`/workspaces/${wsSlug}/projects/${projeto}/views/`, { name: nome });
    expect(res.status).toBe(201);
    return ((await res.json()) as any).id as string;
  };

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser({ email: "fav-views-owner@plane.test" });
    ownerId = owner.id;
    client = apiClient((await createApiToken(owner.id)).token);
    const ws = await createWorkspace(owner.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    projectId = (await createProject(ws.id, owner.id, { identifier: "FAVV" })).id;
    outroProjectId = (await createProject(ws.id, owner.id, { identifier: "FAVW" })).id;

    const colega = await createUser({ email: "fav-views-colega@plane.test" });
    await addMember(wsId, colega.id, 15, projectId, 15);
    outroMembro = apiClient((await createApiToken(colega.id)).token);
  });

  afterAll(() => cleanDb());

  const favoritas = (projeto = projectId) => `/workspaces/${wsSlug}/projects/${projeto}/user-favorite-views/`;
  const views = (projeto = projectId) => `/workspaces/${wsSlug}/projects/${projeto}/views/`;

  const listarFavoritas = async (c = client, projeto = projectId) => {
    const res = await c.get(favoritas(projeto));
    expect(res.status).toBe(200);
    return (await res.json()) as any[];
  };

  it("the list starts empty and returns a plain array", async () => {
    const lista = await listarFavoritas();
    expect(lista).toBeInstanceOf(Array);
    expect(lista).toHaveLength(0);
  });

  it("favoriting returns 204 and starts listing the view", async () => {
    const viewId = await criarView("Chamados atrasados");

    const res = await client.post(favoritas(), { view: viewId });
    expect(res.status).toBe(204);

    const lista = await listarFavoritas();
    expect(lista).toHaveLength(1);
    expect(lista[0].view).toBe(viewId);
    expect(lista[0].entity_type).toBe("view");
    expect(lista[0].name).toBe("Chamados atrasados");
    expect(lista[0].project_id).toBe(projectId);
  });

  it("the favorite also appears in the general favorites list", async () => {
    const gerais = (await (await client.get(`/workspaces/${wsSlug}/user-favorites/`)).json()) as any[];
    expect(gerais.some((f) => f.entity_type === "view")).toBe(true);
  });

  it("the view now comes with is_favorite true", async () => {
    const lista = (await (await client.get(views())).json()) as any;
    const favorita = lista.results.find((v: any) => v.name === "Chamados atrasados");
    expect(favorita.is_favorite).toBe(true);

    const detalhe = (await (await client.get(`${views()}${favorita.id}/`)).json()) as any;
    expect(detalhe.is_favorite).toBe(true);
  });

  it("favoriting twice does not duplicate the record", async () => {
    const viewId = (await listarFavoritas())[0].view;
    expect((await client.post(favoritas(), { view: viewId })).status).toBe(204);
    expect(await listarFavoritas()).toHaveLength(1);
  });

  it("the favorite belongs to whoever favorited it — another member does not see it", async () => {
    expect(await listarFavoritas(outroMembro)).toHaveLength(0);
    const lista = (await (await outroMembro.get(views())).json()) as any;
    expect(lista.results.every((v: any) => v.is_favorite === false)).toBe(true);
  });

  it("unfavoriting returns 204 and removes it from the list", async () => {
    const viewId = (await listarFavoritas())[0].view;

    const res = await client.delete(`${favoritas()}${viewId}/`);
    expect(res.status).toBe(204);

    expect(await listarFavoritas()).toHaveLength(0);
    const lista = (await (await client.get(views())).json()) as any;
    expect(lista.results.find((v: any) => v.id === viewId).is_favorite).toBe(false);
  });

  it("unfavoriting what is not a favorite returns 404", async () => {
    const viewId = await criarView("Nunca favoritada");
    expect((await client.delete(`${favoritas()}${viewId}/`)).status).toBe(404);
  });

  it("favoriting without informing the view returns 400", async () => {
    expect((await client.post(favoritas(), {})).status).toBe(400);
  });

  it("favoriting a nonexistent view returns 404", async () => {
    const res = await client.post(favoritas(), { view: "00000000-0000-0000-0000-000000000000" });
    expect(res.status).toBe(404);
  });

  it("favoriting a view from another project returns 404", async () => {
    const alheia = await criarView("View do outro sistema", outroProjectId);
    expect((await client.post(favoritas(), { view: alheia })).status).toBe(404);
  });

  it("whoever is not a project member neither lists nor favorites", async () => {
    const estranho = await createUser({ email: "fav-views-estranho@plane.test" });
    await addMember(wsId, estranho.id, 15);
    const estranhoClient = apiClient((await createApiToken(estranho.id)).token);

    expect((await estranhoClient.get(favoritas())).status).toBe(403);
    expect((await estranhoClient.post(favoritas(), { view: "00000000-0000-0000-0000-000000000000" })).status).toBe(403);
  });
});
