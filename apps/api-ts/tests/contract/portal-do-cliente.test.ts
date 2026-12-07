/**
 * Client portal: sign in, open a request and follow up on what was opened.
 *
 * Three guarantees the portal must give, and that this file enforces:
 *
 *  1. The portal account is NOT a Plane user — its badge does not open the
 *     product's authenticated routes.
 *  2. A request is born in the project's TRIAGE, like any external entry.
 *  3. Each account reads only what it opened itself.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
  TEST_API_BASE_URL,
} from "@tests/helpers/factory";

const SENHA = "portal-secreto-123";

/** Portal HTTP client: its own token in Authorization, no X-Api-Key. */
function portalClient(token = "") {
  const base = `${TEST_API_BASE_URL}/portal/api`;
  const cabecalhos = () => ({
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  return {
    get: (caminho: string) => fetch(`${base}${caminho}`, { headers: cabecalhos() }),
    post: (caminho: string, body: unknown) =>
      fetch(`${base}${caminho}`, { method: "POST", headers: cabecalhos(), body: JSON.stringify(body) }),
  };
}

describe("Client portal", () => {
  let admin: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projetoId: string;
  let outroProjetoId: string;
  let contaId: string;
  let token: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const apiToken = await createApiToken(user.id);
    admin = apiClient(apiToken.token);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    projetoId = (await createProject(ws.id, user.id, { name: "SIART", identifier: "SIART" })).id;
    outroProjetoId = (await createProject(ws.id, user.id, { name: "Contábil", identifier: "CONTAB" })).id;

    const criada = await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: "Prefeitura de Teste",
      email: "cliente@prefeitura.test",
      password: SENHA,
      project_ids: [projetoId],
    });
    contaId = ((await criada.json()) as any).id;
  });

  afterAll(() => cleanDb());

  it("refuses a wrong e-mail or password without saying which of the two", async () => {
    const res = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "cliente@prefeitura.test",
      senha: "errada",
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as any).detail).toBe("Invalid email or password.");
  });

  it("signs in with e-mail and password and returns the portal badge", async () => {
    const res = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "cliente@prefeitura.test",
      senha: SENHA,
    });
    expect(res.status).toBe(200);
    const dados = (await res.json()) as any;
    expect(dados.token).toBeTruthy();
    expect(dados.conta.nome).toBe("Prefeitura de Teste");
    token = dados.token;
  });

  it("the portal badge does not open an authenticated Plane route", async () => {
    const res = await fetch(`${TEST_API_BASE_URL}/api/v1/workspaces/${wsSlug}/projects/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(401);
  });

  it("lists only the systems released to the account", async () => {
    const res = await portalClient(token).get("/sistemas");
    const dados = (await res.json()) as any;
    expect(dados.results.map((s: any) => s.id)).toEqual([projetoId]);
  });

  it("refuses to open a request in a system not released", async () => {
    const res = await portalClient(token).post("/solicitacoes", {
      sistema_id: outroProjetoId,
      titulo: "Não deveria entrar",
    });
    expect(res.status).toBe(403);
  });

  it("requires the summary on one line", async () => {
    const res = await portalClient(token).post("/solicitacoes", { sistema_id: projetoId, titulo: "   " });
    expect(res.status).toBe(400);
  });

  // Since 19/11/2026 the portal request is born in Atendimento, before triage.
  it("opens the request in support and returns the ticket code", async () => {
    const res = await portalClient(token).post("/solicitacoes", {
      sistema_id: projetoId,
      titulo: "Não consigo emitir a segunda via",
      descricao_html: "<p>Dá erro ao clicar em emitir.</p>",
    });
    expect(res.status).toBe(201);
    const solicitacao = (await res.json()) as any;
    expect(solicitacao.situacao).toBe("In service");
    expect(solicitacao.codigo).toStartWith("SIART-");
    expect(solicitacao.codigo).not.toBe("SIART-0");
  });

  it("the request shows up in the project's triage inbox for the team", async () => {
    const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/inbox-issues/`);
    const dados = (await res.json()) as any;
    expect(dados.results.length).toBe(1);
    expect(dados.results[0].source).toBe("portal");
  });

  it("each account reads only what it opened itself", async () => {
    const outra = await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: "Câmara de Teste",
      email: "camara@teste.test",
      password: SENHA,
      project_ids: [projetoId],
    });
    expect(outra.status).toBe(201);
    const entrada = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "camara@teste.test",
      senha: SENHA,
    });
    const tokenDaCamara = ((await entrada.json()) as any).token;

    const minhas = (await (await portalClient(token).get("/solicitacoes")).json()) as any;
    const dela = (await (await portalClient(tokenDaCamara).get("/solicitacoes")).json()) as any;
    expect(minhas.results.length).toBe(1);
    expect(dela.results.length).toBe(0);
  });

  /**
   * The portal is a public route: whatever arrives in the body and the URL comes
   * from anyone's browser. An id that is not a UUID reached Prisma raw and
   * became a 500 with the driver stack in the log — leaking the database shape
   * and turning a typing mistake into a server error. The right answer is the
   * same as for an id that does not exist, so as not to tell "malformed" apart
   * from "not yours".
   */
  describe("a malformed id does not become a server error", () => {
    it("a sistema_id that is not a UUID is refused as an unavailable system", async () => {
      const res = await portalClient(token).post("/solicitacoes", {
        titulo: "Chute no identificador",
        sistema_id: "ALMOXA",
      });
      expect(res.status).toBe(403);
    });

    it("a request without any sistema_id too", async () => {
      const res = await portalClient(token).post("/solicitacoes", { titulo: "Sem sistema" });
      expect(res.status).toBe(403);
    });

    it("attaching to a request with a malformed id answers 404, not 500", async () => {
      const corpo = new FormData();
      corpo.append("arquivo", new Blob(["oi"], { type: "text/plain" }), "nota.txt");
      const res = await fetch(`${TEST_API_BASE_URL}/portal/api/solicitacoes/nao-e-uuid/anexos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: corpo,
      });
      expect(res.status).toBe(404);
    });

    it("reading a request with a malformed id answers 404, not 500", async () => {
      const res = await portalClient(token).get("/solicitacoes/nao-e-uuid");
      expect(res.status).toBe(404);
    });
  });

  it("a deactivated account stops signing in immediately", async () => {
    await admin.patch(`/workspaces/${wsSlug}/portal-accounts/${contaId}`, { is_active: false });
    const res = await portalClient(token).get("/solicitacoes");
    expect(res.status).toBe(401);
  });

  it("only a workspace administrator manages the portal accounts", async () => {
    const outro = await createUser();
    const tokenDele = await createApiToken(outro.id);
    const res = await apiClient(tokenDele.token).get(`/workspaces/${wsSlug}/portal-accounts/`);
    expect([401, 403]).toContain(res.status);
  });
});
