/**
 * Preferences of the home page widget grid: each person stores, per workspace,
 * the order, size and on/off state of each widget. It reads, saves, migrates
 * those still on the old format and rejects those not logged in.
 * Real API + test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  addMember,
  apiClient,
  createApiToken,
  createUser,
  createWorkspace,
  TEST_API_BASE_URL,
} from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";
import { cleanDb } from "@tests/helpers/setup";

const LAYOUT = [
  { chave: "mural", ordem: 0, tamanho: "1/1", ligado: true },
  { chave: "widget:0198c1d2-aaaa-7bbb-8ccc-123456789abc", ordem: 1, tamanho: "1/2", ligado: true },
  { chave: "perfil", ordem: 2, tamanho: "1/3", ligado: false },
];

describe("home widget preferences", () => {
  let ana: ReturnType<typeof apiClient>;
  let bia: ReturnType<typeof apiClient>;
  let anaId: string;
  let biaId: string;
  let slug: string;
  let outroSlug: string;
  let workspaceId: string;

  const rota = (outro?: string) => `/workspaces/${outro ?? slug}/home-preferences/`;

  beforeAll(async () => {
    await cleanDb();
    const dona = await createUser({ firstName: "Ana" });
    anaId = dona.id;
    ana = apiClient((await createApiToken(dona.id)).token);
    const ws = await createWorkspace(dona.id);
    slug = ws.slug;
    workspaceId = ws.id;
    outroSlug = (await createWorkspace(dona.id)).slug;

    const outra = await createUser({ firstName: "Bia" });
    biaId = outra.id;
    bia = apiClient((await createApiToken(outra.id)).token);
    await addMember(ws.id, outra.id, 15);
  });

  afterAll(() => cleanDb());

  const readWidgets = async (client = ana, s = slug) => {
    const res = await client.get(rota(s));
    expect(res.status).toBe(200);
    return ((await res.json()) as { widgets: unknown[] }).widgets;
  };

  it("with nothing saved it returns an empty list", async () => {
    expect(await readWidgets()).toEqual([]);
  });

  it("saves the grid and reads it back unchanged", async () => {
    const res = await ana.put(rota(), { widgets: LAYOUT });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { widgets: unknown[] }).widgets).toEqual(LAYOUT);
    expect(await readWidgets()).toEqual(LAYOUT);
  });

  it("the grid is per person and per workspace", async () => {
    expect(await readWidgets(bia)).toEqual([]);
    expect(await readWidgets(ana, outroSlug)).toEqual([]);
  });

  it("does not delete the other preferences stored in the same place", async () => {
    const props = await prismaReal().workspaceUserProperties.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: anaId } },
    });
    await prismaReal().workspaceUserProperties.update({
      where: { id: props!.id },
      data: { displayFilters: { ...(props!.displayFilters as object), quick_links: [{ id: "link-1" }] } },
    });
    await ana.put(rota(), { widgets: LAYOUT.slice(0, 1) });
    const depois = await prismaReal().workspaceUserProperties.findUnique({ where: { id: props!.id } });
    expect((depois!.displayFilters as Record<string, unknown>).quick_links).toEqual([{ id: "link-1" }]);
  });

  it("an invalid size is rejected in the item's field", async () => {
    const res = await ana.put(rota(), { widgets: [{ chave: "mural", ordem: 0, tamanho: "3/4", ligado: true }] });
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as { errors: { path: string; message: string }[] };
    expect(corpo.errors).toEqual([
      { path: "widgets[0].tamanho", message: "Choose a size: 1/3, 1/2, 2/3 or full." },
    ]);
  });

  it("migrates those still on the old format and, on save, the old one is gone", async () => {
    await prismaReal().workspaceUserProperties.create({
      data: {
        workspaceId,
        userId: biaId,
        displayFilters: {
          widget_preferences: {
            recents: { is_enabled: false, sort_order: 3 },
            my_work_items: { is_enabled: true, sort_order: 7 },
          },
        },
      },
    });
    expect(await readWidgets(bia)).toEqual([
      { chave: "my_work_items", ordem: 0, tamanho: null, ligado: true },
      { chave: "recents", ordem: 1, tamanho: null, ligado: false },
    ]);

    expect((await bia.put(rota(), { widgets: LAYOUT })).status).toBe(200);
    const gravado = await prismaReal().workspaceUserProperties.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: biaId } },
    });
    const filtros = gravado!.displayFilters as Record<string, unknown>;
    expect(filtros.widget_preferences).toBeUndefined();
    expect(filtros.home_widgets).toEqual(LAYOUT);
  });

  it("without a key and without a session it is 401", async () => {
    const url = `${TEST_API_BASE_URL}/api/v1${rota()}`;
    expect((await fetch(url)).status).toBe(401);
    const put = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: LAYOUT }),
    });
    expect(put.status).toBe(401);
  });

  it("someone outside the workspace neither reads nor saves", async () => {
    const estranha = await createUser({ firstName: "Cida" });
    const cida = apiClient((await createApiToken(estranha.id)).token);
    expect((await cida.get(rota())).status).toBe(403);
    expect((await cida.put(rota(), { widgets: LAYOUT })).status).toBe(403);
  });
});
