/**
 * Pinning and unpinning sidebar items through the real API: every key in the
 * catalog (workspace ones and personal ones) accepts both states, the choice comes back
 * on read and stays separate per person and per workspace.
 *
 * Requires an API running against the test database (API_BASE_URL).
 */
import { beforeAll, describe, expect, it } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createMemberWithToken, createUser, createWorkspace } from "@tests/helpers/factory";

type Client = ReturnType<typeof apiClient>;
type Preferencia = { key: string; is_pinned: boolean; sort_order: number };

// Sidebar catalog (packages/constants: WORKSPACE_SIDEBAR_*_NAVIGATION_ITEMS).
// The workspace keys that already obeyed were only chat, views, analytics and archives.
const CHAVES_DO_CATALOGO = [
  "your_work",
  "stickies",
  "drafts",
  "projects",
  "all-work-items",
  "global-intake",
  "visits",
  "chat",
  "contatos",
  "mural",
  "wiki",
  "ouvidoria",
  "denuncias",
  "curriculos",
  "pos-atendimento",
  "links-uteis",
  "views",
  "analytics",
  "reports",
  "archives",
];

const readPreferencias = async (client: Client, slug: string) => {
  const res = await client.get(`/workspaces/${slug}/sidebar-preferences/`);
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, Preferencia>;
};

const sendLote = async (client: Client, slug: string, itens: Array<Partial<Preferencia> & { key: string }>) => {
  const res = await client.patch(`/workspaces/${slug}/sidebar-preferences/`, itens);
  expect(res.status).toBe(200);
};

describe("pinning of sidebar items", () => {
  let slug: string;
  let outroSlug: string;
  let dono: Client;
  let colega: Client;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    slug = ws.slug;
    dono = apiClient((await createApiToken(owner.id)).token);
    colega = apiClient((await createMemberWithToken(ws.id, 15)).token);
    outroSlug = (await createWorkspace(owner.id)).slug;
  });

  it.each(CHAVES_DO_CATALOGO)("unpins and pins again %s, item by item", async (chave) => {
    const desfixar = await dono.patch(`/workspaces/${slug}/sidebar-preferences/${chave}/`, { is_pinned: false });
    expect(desfixar.status).toBe(200);
    expect((await readPreferencias(dono, slug))[chave]?.is_pinned).toBe(false);

    const fixar = await dono.patch(`/workspaces/${slug}/sidebar-preferences/${chave}/`, { is_pinned: true });
    expect(fixar.status).toBe(200);
    expect((await readPreferencias(dono, slug))[chave]?.is_pinned).toBe(true);
  });

  it("unpins the whole catalog in a single batch and each key comes back unpinned, with the order", async () => {
    await sendLote(
      dono,
      slug,
      CHAVES_DO_CATALOGO.map((key, indice) => ({ key, is_pinned: false, sort_order: indice * 10 }))
    );

    const lidas = await readPreferencias(dono, slug);
    for (const [indice, chave] of CHAVES_DO_CATALOGO.entries()) {
      expect(lidas[chave]).toEqual({ key: chave, is_pinned: false, sort_order: indice * 10 });
    }
  });

  it("changing only the order does not undo the stored pin", async () => {
    await sendLote(dono, slug, [{ key: "mural", is_pinned: true, sort_order: 1 }]);
    await sendLote(dono, slug, [{ key: "mural", sort_order: 5 }]);

    expect((await readPreferencias(dono, slug)).mural).toEqual({ key: "mural", is_pinned: true, sort_order: 5 });
  });

  // Two clicks in a row on the More menu go out as simultaneous requests; the
  // second must not erase what the first stored.
  it("simultaneous clicks on different items store all of them", async () => {
    const chaves = ["contatos", "ouvidoria", "denuncias", "curriculos", "visits", "reports"];
    const respostas = await Promise.all(
      chaves.map((chave) => dono.patch(`/workspaces/${slug}/sidebar-preferences/${chave}/`, { is_pinned: true }))
    );
    expect(respostas.map((r) => r.status)).toEqual(chaves.map(() => 200));
    await Promise.all(chaves.map((chave) => sendLote(dono, slug, [{ key: chave, is_pinned: false, sort_order: 7 }])));

    const lidas = await readPreferencias(dono, slug);
    for (const chave of chaves) expect(lidas[chave]).toEqual({ key: chave, is_pinned: false, sort_order: 7 });
  });

  it("one person's choice does not appear to the other nor in another workspace", async () => {
    await sendLote(dono, slug, [{ key: "wiki", is_pinned: false, sort_order: 0 }]);

    expect((await readPreferencias(colega, slug)).wiki).toBeUndefined();
    expect((await readPreferencias(dono, outroSlug)).wiki).toBeUndefined();
  });
});
