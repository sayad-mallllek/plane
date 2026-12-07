/**
 * History of the backups panel (`GET /api/v1/tv/:slug/backups/historico/`): the
 * detail the interactive panel opens when clicking an entity × system cell.
 *
 * Same entry point as the other TV routes: panel key (no login) or session of
 * someone who can view reports. Without `LEGACY_BACKUP_DB_URL` the source is the
 * empty one, so the list comes back empty — what is checked here is the
 * CONTRACT: who enters, what is rejected and in which field.
 *
 * Requires an API running against the test database (API_BASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  TEST_API_BASE_URL,
  apiClient,
  createApiToken,
  createEntity,
  createMemberWithToken,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

describe("backup panel history", () => {
  let slug: string;
  let entidadeId: string;
  let deOutroEspacoId: string;
  let chaveDeBackups: string;
  let chaveDoTi: string;
  let gestorToken: string;
  let visualizadorToken: string;

  const historico = (busca: string) => `${TEST_API_BASE_URL}/api/v1/tv/${slug}/backups/historico/${busca}`;
  const comChave = (busca: string, chave: string) => fetch(historico(busca), { headers: { "X-Panel-Key": chave } });

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser();
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;
    await seedWorkflowRoles(prisma, ws.id);
    const admin = apiClient((await createApiToken(dono.id)).token);

    const entidade = await createEntity(ws.id, { name: "Prefeitura de Naviraí", city: "Naviraí", state: "MS" });
    entidadeId = entidade.id;

    const outroDono = await createUser();
    const outro = await createWorkspace(outroDono.id);
    deOutroEspacoId = (await createEntity(outro.id, { name: "Câmara de Coxim" })).id;

    const gestao = `/workspaces/${slug}/tv-panels/keys/`;
    const backups = (await (await admin.post(gestao, { name: "TV da infra", scopes: ["backups"] })).json()) as any;
    chaveDeBackups = backups.key;
    const doTi = (await (await admin.post(gestao, { name: "TV do TI", scopes: ["ti"] })).json()) as any;
    chaveDoTi = doTi.key;

    gestorToken = (await createMemberWithToken(ws.id, 18)).token;
    visualizadorToken = (await createMemberWithToken(ws.id, 5)).token;
  });

  afterAll(async () => {
    await cleanDb();
  });

  it("without a key and without a session it is 401", async () => {
    expect((await fetch(historico(`?entidade=${entidadeId}`))).status).toBe(401);
  });

  it("a key from another panel does not open the history", async () => {
    expect((await comChave(`?entidade=${entidadeId}`, chaveDoTi)).status).toBe(403);
  });

  it("any member of the workspace opens the history without a key, including the Viewer", async () => {
    const comSessao = await fetch(historico(`?entidade=${entidadeId}`), { headers: { "X-Api-Key": gestorToken } });
    expect(comSessao.status).toBe(200);
    const visualizador = await fetch(historico(`?entidade=${entidadeId}`), {
      headers: { "X-Api-Key": visualizadorToken },
    });
    expect(visualizador.status).toBe(200);
  });

  it("without an entity, the rejection comes back in the field", async () => {
    const res = await comChave("", chaveDeBackups);
    const corpo = (await res.json()) as any;
    expect(res.status).toBe(400);
    expect(corpo.errors).toEqual([{ path: "entidade", message: "Enter the backup entity." }]);
  });

  it("a system outside the panel's four comes back in the system field", async () => {
    const res = await comChave(`?entidade=${entidadeId}&sistema=99`, chaveDeBackups);
    const corpo = (await res.json()) as any;
    expect(res.status).toBe(400);
    expect(corpo.errors).toEqual([{ path: "sistema", message: "Choose one of the panel systems." }]);
  });

  it("an entity from another workspace is 404", async () => {
    expect((await comChave(`?entidade=${deOutroEspacoId}`, chaveDeBackups)).status).toBe(404);
  });

  it("brings the entity, the window and the list of uploads", async () => {
    const res = await comChave(`?entidade=${entidadeId}&sistema=3&dias=7`, chaveDeBackups);
    const corpo = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(corpo).toMatchObject({
      dias: 7,
      sistema: 3,
      entidade: { id: entidadeId, nome: "Prefeitura de Naviraí", cidade: "Naviraí", uf: "MS" },
      total: 0,
    });
    // With no legacy MySQL configured the source is the empty one: empty list, without breaking.
    expect(corpo.envios).toEqual([]);
    expect(typeof corpo.gerado_em).toBe("string");
  });

  it("the window ranges from 1 to 180 days and falls to 30 when nothing comes", async () => {
    const padrao = (await (await comChave(`?entidade=${entidadeId}`, chaveDeBackups)).json()) as any;
    expect(padrao.dias).toBe(30);
    expect(padrao.sistema).toBeNull();

    const teto = (await (await comChave(`?entidade=${entidadeId}&dias=5000`, chaveDeBackups)).json()) as any;
    expect(teto.dias).toBe(180);
  });
});
