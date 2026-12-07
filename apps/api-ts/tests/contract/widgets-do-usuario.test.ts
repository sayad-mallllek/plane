/**
 * "My" widgets: any active member uploads a widget that only shows up on their
 * own home. Whoever administers the instance (or is in TI) sees those widgets in
 * the "De usuários" tab and can make them global.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { strToU8, zipSync } from "fflate";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  addMember,
  apiClient,
  createApiToken,
  createUser,
  createWorkspace,
  TEST_API_BASE_URL,
} from "@tests/helpers/factory";

const API = `${TEST_API_BASE_URL}/api/v1`;

function buildWidgetZip(name: string, version = "1.0.0", extra: Record<string, unknown> = {}): Blob {
  const manifest = JSON.stringify({
    name,
    version,
    author: "Pessoa",
    entry: "widget.js",
    permissions: ["worker-items.read"],
    ...extra,
  });
  const zipped = zipSync({
    "manifest.json": strToU8(manifest),
    "widget.js": strToU8("export default function Widget() { return null; }"),
  });
  return new Blob([zipped], { type: "application/zip" });
}

function uploadTo(path: string, token: string, zip: Blob) {
  const form = new FormData();
  form.append("file", zip, "widget.zip");
  return fetch(`${API}${path}`, { method: "POST", headers: { "X-Api-Key": token }, body: form });
}

const idsDe = (res: { results: Array<{ id: string }> }) => res.results.map((w) => w.id);

describe("user widgets", () => {
  let autora: { id: string; token: string };
  let outra: { id: string; token: string };
  let admin: { id: string; token: string };
  let semEspaco: { id: string; token: string };
  let meuId: string;

  const createPessoa = async (workspaceId?: string) => {
    const user = await createUser();
    if (workspaceId) await addMember(workspaceId, user.id, 15);
    const token = await createApiToken(user.id);
    return { id: user.id, token: token.token };
  };

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser();
    const ws = await createWorkspace(dono.id);
    autora = await createPessoa(ws.id);
    outra = await createPessoa(ws.id);
    admin = await createPessoa(ws.id);
    await prisma.user.update({ where: { id: admin.id }, data: { isInstanceAdmin: true } });
    semEspaco = await createPessoa();
  });

  afterAll(() => cleanDb());

  it("a regular member uploads their own widget without being admin", async () => {
    const res = await uploadTo("/widgets/mine/", autora.token, buildWidgetZip("Meu painel"));
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.scope).toBe("user");
    expect(body.owner_user_id).toBe(autora.id);
    expect(body.status).toBe("ACTIVE");
    meuId = body.id;
  });

  it("whoever is in no active workspace cannot upload", async () => {
    const res = await uploadTo("/widgets/mine/", semEspaco.token, buildWidgetZip("Sem espaço"));
    expect(res.status).toBe(403);
  });

  it("the manifest goes through the same validation as the global upload", async () => {
    const res = await uploadTo("/widgets/mine/", autora.token, buildWidgetZip("Ruim", "1.0"));
    expect(res.status).toBe(400);
  });

  it("the same version of the same widget does not go in twice for the same person", async () => {
    const res = await uploadTo("/widgets/mine/", autora.token, buildWidgetZip("Meu painel"));
    expect(res.status).toBe(409);
  });

  it("another person can have a widget with the same name and version", async () => {
    const res = await uploadTo("/widgets/mine/", outra.token, buildWidgetZip("Meu painel"));
    expect(res.status).toBe(201);
  });

  it("GET /widgets/mine/ lists only the person's own", async () => {
    const res = await apiClient(autora.token).get("/widgets/mine/");
    expect(res.status).toBe(200);
    expect(idsDe((await res.json()) as any)).toEqual([meuId]);
  });

  it("the home listing returns mine to the author", async () => {
    const res = await apiClient(autora.token).get("/widgets/?status=ACTIVE");
    expect(idsDe((await res.json()) as any)).toContain(meuId);
  });

  it("the private widget does not show up for another person", async () => {
    const lista = await apiClient(outra.token).get("/widgets/?status=ACTIVE");
    expect(idsDe((await lista.json()) as any)).not.toContain(meuId);
    expect((await apiClient(outra.token).get(`/widgets/${meuId}`)).status).toBe(404);
    expect((await apiClient(outra.token).get(`/widgets/${meuId}/assets/widget.js`)).status).toBe(404);
  });

  it("the SDK gateway refuses another person's private widget", async () => {
    const res = await fetch(`${API}/widget-sdk/users/me`, {
      headers: { "X-Api-Key": outra.token, "X-Widget-Id": meuId },
    });
    expect(res.status).toBe(403);
  });

  it("the author loads the bundle of their own widget", async () => {
    expect((await apiClient(autora.token).get(`/widgets/${meuId}/assets/widget.js`)).status).toBe(200);
  });

  it("the De usuários tab is only for whoever administers", async () => {
    expect((await apiClient(autora.token).get("/widgets/?scope=users")).status).toBe(403);
    const res = await apiClient(admin.token).get("/widgets/?scope=users");
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    const meu = body.results.find((w: any) => w.id === meuId);
    expect(meu.owner).toMatchObject({ id: autora.id });
    expect(meu.created_at).toBeTruthy();
    expect(meu.version).toBe("1.0.0");
  });

  it("the Globais tab does not mix in user widgets", async () => {
    const res = await apiClient(admin.token).get("/widgets/?scope=global");
    expect(idsDe((await res.json()) as any)).not.toContain(meuId);
  });

  it("whoever is not an admin cannot make it global", async () => {
    const res = await apiClient(autora.token).post(`/widgets/${meuId}/make-global/`, {});
    expect(res.status).toBe(403);
  });

  it("the admin makes it global and the widget starts showing up for everyone", async () => {
    const res = await apiClient(admin.token).post(`/widgets/${meuId}/make-global/`, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.scope).toBe("global");
    expect(body.owner_user_id).toBeNull();

    const lista = await apiClient(outra.token).get("/widgets/?status=ACTIVE");
    expect(idsDe((await lista.json()) as any)).toContain(meuId);
  });

  it("once global, it leaves the author's GET /widgets/mine/", async () => {
    const res = await apiClient(autora.token).get("/widgets/mine/");
    expect(idsDe((await res.json()) as any)).not.toContain(meuId);
  });

  it("making a widget that is already global global answers 400", async () => {
    const res = await apiClient(admin.token).post(`/widgets/${meuId}/make-global/`, {});
    expect(res.status).toBe(400);
  });

  it("making it global with a name and version already published answers 409", async () => {
    const res = await apiClient(outra.token).get("/widgets/mine/");
    const [doOutro] = idsDe((await res.json()) as any);
    const conflito = await apiClient(admin.token).post(`/widgets/${doOutro}/make-global/`, {});
    expect(conflito.status).toBe(409);
  });

  it("a person removes their own widget, but not another's", async () => {
    const enviado = await uploadTo("/widgets/mine/", autora.token, buildWidgetZip("Rascunho", "0.1.0"));
    const { id } = (await enviado.json()) as any;
    expect((await apiClient(outra.token).delete(`/widgets/mine/${id}/`)).status).toBe(404);
    expect((await apiClient(autora.token).delete(`/widgets/mine/${id}/`)).status).toBe(204);
    expect((await apiClient(autora.token).get(`/widgets/${id}`)).status).toBe(404);
  });

  it("the admin removes a user's widget", async () => {
    const enviado = await uploadTo("/widgets/mine/", autora.token, buildWidgetZip("Outro", "0.2.0"));
    const { id } = (await enviado.json()) as any;
    expect((await apiClient(admin.token).delete(`/widgets/${id}`)).status).toBe(204);
  });
});
