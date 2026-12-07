/**
 * Customer portal: formatted text and attachments.
 *
 * What this file enforces, and why:
 *
 *  1. The customer writes with formatting — bold, list, link — and it arrives
 *     whole in the issue. What they CANNOT send is a script, click event or
 *     `javascript:`: the text is sanitized on the server before becoming an
 *     issue, because whoever types there is someone from outside.
 *  2. The customer's attachment becomes an attachment of the issue — the same
 *     `issue_attachments` that the team already reads, in the same place on the screen.
 *  3. Upload is a hostile surface: a type outside the list, a file above the cap and
 *     too many files per request are refused with the reason in
 *     Portuguese.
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

/** A real 1x1 PNG: the file signature is checked on the server. */
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49,
  0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00,
  0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** Minimal MP4: `....ftypisom` — enough for the signature check. */
const MP4 = Uint8Array.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f,
  0x6d, 0x69, 0x73, 0x6f, 0x32,
]);

function pngComTamanho(bytes: number): Blob {
  const enchimento = new Uint8Array(Math.max(0, bytes - PNG.length));
  return new Blob([PNG, enchimento], { type: "image/png" });
}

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
    /** Multipart: the Content-Type comes from FormData, it cannot be set by hand. */
    anexar: (caminho: string, arquivo: Blob, nome: string) => {
      const formulario = new FormData();
      formulario.append("arquivo", arquivo, nome);
      return fetch(`${base}${caminho}`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formulario,
      });
    },
  };
}

describe("Customer portal — rich text and attachments", () => {
  let admin: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projetoId: string;
  let token: string;
  let solicitacaoId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const apiToken = await createApiToken(user.id);
    admin = apiClient(apiToken.token);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    projetoId = (await createProject(ws.id, user.id, { name: "Almoxarifado", identifier: "ALMOXA" })).id;

    await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: "Prefeitura de Teste",
      email: "anexos@prefeitura.test",
      password: SENHA,
      project_ids: [projetoId],
    });
    const entrada = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "anexos@prefeitura.test",
      senha: SENHA,
    });
    token = ((await entrada.json()) as any).token;
  });

  afterAll(() => cleanDb());

  // ── Formatted text ────────────────────────────────────────────────────────

  it("stores the formatting the customer wrote", async () => {
    const res = await portalClient(token).post("/solicitacoes", {
      sistema_id: projetoId,
      titulo: "Erro ao emitir a segunda via",
      descricao_html:
        "<p>Acontece <strong>toda</strong> vez que eu clico em <em>emitir</em>.</p>" +
        "<ul><li>Passo um</li><li>Passo dois</li></ul>" +
        '<p><a href="https://prefeitura.gov.br/iptu">A tela é esta</a></p>',
    });
    expect(res.status).toBe(201);
    const solicitacao = (await res.json()) as any;
    solicitacaoId = solicitacao.id;
    expect(solicitacao.descricao_html).toContain("<strong>toda</strong>");
    expect(solicitacao.descricao_html).toContain("<li>Passo um</li>");
    expect(solicitacao.descricao_html).toContain('href="https://prefeitura.gov.br/iptu"');
  });

  it("strips script, click event and javascript: from the customer's text", async () => {
    const res = await portalClient(token).post("/solicitacoes", {
      sistema_id: projetoId,
      titulo: "Tentativa de script",
      descricao_html:
        '<p onclick="roubar()">Olá</p><script>alert(1)</script>' +
        '<p><a href="javascript:alert(2)">clique</a></p><img src="x" onerror="alert(3)" />',
    });
    expect(res.status).toBe(201);
    const html = ((await res.json()) as any).descricao_html as string;
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("Olá");
    // The link text stays readable even with the address refused.
    expect(html).toContain("clique");
  });

  it("the team receives the same formatted text in the issue", async () => {
    const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${solicitacaoId}/`);
    expect(res.status).toBe(200);
    const chamado = (await res.json()) as any;
    expect(chamado.description_html).toContain("<strong>toda</strong>");
  });

  // ── Attachments ───────────────────────────────────────────────────────────

  it("accepts an image and returns the request attachment", async () => {
    const res = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([PNG], { type: "image/png" }),
      "tela-do-erro.png"
    );
    expect(res.status).toBe(201);
    const anexo = (await res.json()) as any;
    expect(anexo.nome).toBe("tela-do-erro.png");
    expect(anexo.tipo).toBe("image/png");
    expect(anexo.tamanho).toBe(PNG.length);
  });

  it("accepts video", async () => {
    const res = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([MP4], { type: "video/mp4" }),
      "gravacao.mp4"
    );
    expect(res.status).toBe(201);
    expect(((await res.json()) as any).tipo).toBe("video/mp4");
  });

  it("the attachment shows up in the issue, where the team already sees attachments", async () => {
    const res = await admin.get(
      `/assets/v2/workspaces/${wsSlug}/projects/${projetoId}/issues/${solicitacaoId}/attachments/`
    );
    expect(res.status).toBe(200);
    const lista = (await res.json()) as any;
    const anexos: any[] = Array.isArray(lista) ? lista : lista.results;
    expect(anexos.map((a) => a.attributes?.name).toSorted()).toEqual(["gravacao.mp4", "tela-do-erro.png"]);
    // Without an address there is no way for the team to open the file.
    expect(anexos.every((a) => Boolean(a.asset_url))).toBe(true);

    // And the address must actually serve the file. The browser's `/api/`
    // becomes `/api/v1/` in the proxy (see apps/proxy-ts/nginx.conf).
    const imagem = anexos.find((a) => a.attributes?.name === "tela-do-erro.png");
    const arquivo = await admin.get(String(imagem.asset_url).replace(/^\/api\//, "/"));
    expect(arquivo.status).toBe(200);
    expect((await arquivo.arrayBuffer()).byteLength).toBe(PNG.length);
  });

  it("the customer sees their own attachments in the request", async () => {
    const res = await portalClient(token).get(`/solicitacoes/${solicitacaoId}`);
    const solicitacao = (await res.json()) as any;
    expect(solicitacao.anexos.length).toBe(2);
    expect(solicitacao.anexos[0].nome).toBeTruthy();
  });

  it("downloads the attachment the customer themselves sent", async () => {
    const solicitacao = (await (await portalClient(token).get(`/solicitacoes/${solicitacaoId}`)).json()) as any;
    const anexo = solicitacao.anexos.find((a: any) => a.nome === "tela-do-erro.png");
    const res = await fetch(`${TEST_API_BASE_URL}/portal/api/solicitacoes/${solicitacaoId}/anexos/${anexo.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect((await res.arrayBuffer()).byteLength).toBe(PNG.length);
  });

  // ── Hostile surface ──────────────────────────────────────────────────────

  it("refuses an executable", async () => {
    const res = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], { type: "application/x-msdownload" }),
      "virus.exe"
    );
    expect(res.status).toBe(415);
    expect(((await res.json()) as any).detail).toContain("not accepted");
  });

  it("refuses SVG and HTML, which execute script in the browser", async () => {
    const svg = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: "image/svg+xml" }),
      "desenho.svg"
    );
    expect(svg.status).toBe(415);
    const html = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob(["<html><body>oi</body></html>"], { type: "text/html" }),
      "pagina.html"
    );
    expect(html.status).toBe(415);
  });

  it("refuses a file whose extension lies about the content", async () => {
    const res = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])], { type: "image/png" }),
      "disfarcado.png"
    );
    expect(res.status).toBe(415);
  });

  it("refuses a file above the cap", async () => {
    const res = await portalClient(token).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      pngComTamanho(26 * 1024 * 1024),
      "gigante.png"
    );
    expect(res.status).toBe(413);
    expect(((await res.json()) as any).detail).toContain("MB");
  });

  it("refuses exceeding the file limit per request", async () => {
    const cliente = portalClient(token);
    const nova = await cliente.post("/solicitacoes", { sistema_id: projetoId, titulo: "Muitos arquivos" });
    const id = ((await nova.json()) as any).id;

    // One at a time, on purpose: the limit is counted on the server on each send.
    for (let n = 1; n <= 5; n++) {
      // oxlint-disable-next-line no-await-in-loop
      const ok = await cliente.anexar(
        `/solicitacoes/${id}/anexos`,
        new Blob([PNG], { type: "image/png" }),
        `f${n}.png`
      );
      expect(ok.status).toBe(201);
    }
    const excedente = await cliente.anexar(
      `/solicitacoes/${id}/anexos`,
      new Blob([PNG], { type: "image/png" }),
      "f6.png"
    );
    expect(excedente.status).toBe(400);
    expect(((await excedente.json()) as any).detail).toContain("5");
  });

  it("one account cannot attach to another's request", async () => {
    await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: "Câmara de Teste",
      email: "camara-anexos@teste.test",
      password: SENHA,
      project_ids: [projetoId],
    });
    const entrada = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "camara-anexos@teste.test",
      senha: SENHA,
    });
    const tokenDaCamara = ((await entrada.json()) as any).token;
    const res = await portalClient(tokenDaCamara).anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([PNG], { type: "image/png" }),
      "intruso.png"
    );
    expect(res.status).toBe(404);
  });

  it("without a badge it cannot attach", async () => {
    const res = await portalClient().anexar(
      `/solicitacoes/${solicitacaoId}/anexos`,
      new Blob([PNG], { type: "image/png" }),
      "sem-cracha.png"
    );
    expect(res.status).toBe(401);
  });
});
