/**
 * Warning for a repeated phone or e-mail when registering a contact. The
 * "Telefones" phone book left the product (the Contatos registry takes its
 * place); the last test guards the removed route.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createEntity, createUser, createWorkspace } from "@tests/helpers/factory";

describe("contact with a repeated phone or e-mail", () => {
  let client: ReturnType<typeof apiClient>;
  let slug: string;
  let existenteId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    slug = ws.slug;
    client = apiClient((await createApiToken(user.id)).token);
    const entidade = await createEntity(ws.id, { name: "Prefeitura de Ladário" });
    const res = await client.post(`/workspaces/${slug}/entity-contacts/`, {
      name: "Maria Existente",
      email: "maria@ladario.ms.gov.br",
      phone: "(67) 99999-0000",
      entity_id: entidade.id,
    });
    existenteId = ((await res.json()) as any).id;
  });

  const url = (query: string) => `/workspaces/${slug}/entity-contacts/duplicates/?${query}`;

  it("finds by phone in any format", async () => {
    const res = await client.get(url("phone=5567999990000"));
    expect(res.status).toBe(200);
    expect((await res.json()) as any[]).toEqual([
      { id: existenteId, name: "Maria Existente", entity_name: "Prefeitura de Ladário", matches: ["phone"] },
    ]);
  });

  it("finds by e-mail case-insensitively, and combines both reasons", async () => {
    const achados = (await (await client.get(url("email=MARIA@ladario.ms.gov.br&phone=67999990000"))).json()) as any[];
    expect(achados).toEqual([expect.objectContaining({ id: existenteId, matches: ["phone", "email"] })]);
  });

  it("when editing, the contact itself does not count", async () => {
    const achados = (await (await client.get(url(`phone=67999990000&exclude_id=${existenteId}`))).json()) as any[];
    expect(achados).toEqual([]);
  });

  it("without phone or e-mail, the list is empty", async () => {
    expect(await (await client.get(url(""))).json()).toEqual([]);
  });
});

describe("removed phone book", () => {
  it("the phone book route no longer exists", async () => {
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    const client = apiClient((await createApiToken(user.id)).token);
    expect((await client.get(`/workspaces/${ws.slug}/phone-book/`)).status).toBe(404);
  });
});
