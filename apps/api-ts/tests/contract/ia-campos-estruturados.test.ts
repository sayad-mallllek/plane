/**
 * The request's structured fields inside the context sent to the AI.
 *
 * The Aula 18-3 checklist is a paper list and demands the entity, the
 * priority and the due date from the text. In this product the three are **modal selectors**: demanding
 * in the description what is already filled in the field beside it is asking to type
 * twice, and it lowers the grade of a correct request. That is why they travel in the
 * `contexto` — `entidade`, `prioridade`, `prazo` and `tipo` —, and it is the AI service
 * that, seeing them filled, stops demanding the item.
 *
 * The **three** routes evaluate the same request and therefore send the same fields:
 * the suggestion (ghost text), the analysis (on save) and the improvement ("Melhorar com
 * IA"). Each test checks the body that arrived at the fake service, not the response.
 *
 * The technique is that of its neighbor `ia-sugestao-de-requisito.test.ts`: a local fake AI
 * service (`Bun.serve`, port 0) stores what it received, and the API starts in its own
 * process pointed at it — the provider configuration lives in the server
 * process.
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {
  addLabelToIssue,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createLabel,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import {cleanDb} from "@tests/helpers/setup";
import {seedWorkflowRoles} from "@utils/permissions";
import path from "path";

// ── Fake AI service ───────────────────────────────────────────────────────────

type ChamadaIa = {caminho: string; corpo: any};

const SUGESTAO = "O sistema deve recalcular o total do rodapé somando apenas as linhas visíveis.";
const MELHORADO = "<p>O sistema deve somar no rodapé apenas as linhas visíveis do filtro.</p>";

function iniciarIaFalsa() {
  const chamadas: ChamadaIa[] = [];

  /** A minimal response per route: what matters here is what ARRIVED. */
  const RESPOSTA_POR_CAMINHO: Record<string, unknown> = {
    "/sugerir": {sugestao: SUGESTAO, faltando: [], confianca: 0.9},
    "/analisar": {aceitacao: 70, blocos: [{bloco: "Identification", percentual: 100, faltando: []}]},
    "/melhorar": {texto: MELHORADO, mudou: true},
  };

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      chamadas.push({caminho: url.pathname, corpo: await req.json().catch(() => ({}))});
      const resposta = RESPOSTA_POR_CAMINHO[url.pathname];
      if (!resposta) return new Response("caminho desconhecido", {status: 404});
      return Response.json(resposta);
    },
  });

  return {
    base: `http://localhost:${servidor.port}`,
    /** The context that arrived on that route — the object under judgment. */
    contextoDe: (caminho: string) => chamadas.find((c) => c.caminho === caminho)?.corpo?.contexto,
    limpar: () => {
      chamadas.length = 0;
    },
    parar: () => servidor.stop(true),
  };
}

// ── The API, in its own process ───────────────────────────────────────────────

const RAIZ_API = path.resolve(import.meta.dir, "../..");

async function portaLivre(): Promise<number> {
  const tampao = Bun.serve({port: 0, fetch: () => new Response("")});
  // A running server has a port; `port` is only optional in the type.
  const porta = tampao.port!;
  tampao.stop(true);
  return porta;
}

async function esperarSaude(porta: number) {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    const ok = await fetch(`http://localhost:${porta}/api/v1/health/`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return;
    await Bun.sleep(100);
  }
  throw new Error(`A API de teste não subiu na porta ${porta}.`);
}

async function subirApi(configuracao: Record<string, string>) {
  const porta = await portaLivre();
  const processo = Bun.spawn(["bun", "run", "src/index.ts"], {
    cwd: RAIZ_API,
    env: {...process.env, PORT: String(porta), ...configuracao},
    stdout: "pipe",
    stderr: "pipe",
  });
  await esperarSaude(porta);
  return {base: `http://localhost:${porta}/api/v1`, parar: () => processo.kill()};
}

// ── Scenario ──────────────────────────────────────────────────────────────────

describe("Request structured fields in the AI context", () => {
  const ia = iniciarIaFalsa();
  let api: {base: string; parar: () => void};

  let slug: string;
  let projetoId: string;
  /** The request with the four fields filled in the modal. */
  let chamadoId: string;
  /** The request without entity, without due date and without classification. */
  let chamadoCruId: string;
  let entidadeId: string;
  let token: string;

  /** The due date stored on the request — what the modal chose in the date selector. */
  const PRAZO = new Date("2026-09-30T00:00:00.000Z");
  const PRAZO_ISO = PRAZO.toISOString();

  const caminhoSugestao = () => `/workspaces/${slug}/ia/sugestao-de-requisito/`;
  const caminhoAnalise = () => `/workspaces/${slug}/ia/analise-de-chamado/`;
  const caminhoMelhoria = () => `/workspaces/${slug}/ai-assistant/improve-text/`;

  const pedidoDeSugestao = (extra: Record<string, unknown> = {}) => ({
    campo: "comentario",
    texto_atual: "O total do rodapé está errado quando ",
    cursor: 35,
    project_id: projetoId,
    issue_id: chamadoId,
    ...extra,
  });

  const pedidoDeAnalise = (extra: Record<string, unknown> = {}) => ({
    campo: "chamado",
    titulo: "[Folha] Total do rodapé diverge do somatório das linhas",
    descricao: "Ao filtrar por secretaria, o rodapé continua somando as linhas escondidas.",
    project_id: projetoId,
    issue_id: chamadoId,
    ...extra,
  });

  const pedidoDeMelhoria = (extra: Record<string, unknown> = {}) => ({
    content: "<p>o total do rodape ta errado quando filtra por secretaria</p>",
    campo: "descricao",
    project_id: projetoId,
    issue_id: chamadoId,
    ...extra,
  });

  beforeAll(async () => {
    await cleanDb();

    const dono = await createUser();
    token = (await createApiToken(dono.id)).token;
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;

    const projeto = await createProject(ws.id, dono.id, {name: "Recursos Humanos"});
    projetoId = projeto.id;

    const entidade = await createEntity(ws.id, {name: "Prefeitura de Içara"});
    entidadeId = entidade.id;

    // The complete request: entity, priority and due date chosen in the modal, and the
    // type coming from the label, as in the rest of the fork.
    const chamado = await createIssue(projeto.id, ws.id, {
      name: "[Folha] Total do rodapé diverge do somatório das linhas",
      entityId: entidade.id,
      priority: "urgent",
      targetDate: PRAZO,
      descriptionStripped: "Ao filtrar por secretaria, o rodapé continua somando as linhas escondidas.",
      createdById: dono.id,
    });
    chamadoId = chamado.id;
    const rotulo = await createLabel(projeto.id, ws.id, {name: "Correção"});
    await addLabelToIssue(chamado.id, rotulo.id, projeto.id, ws.id);

    // The bare request: no selector touched. `priority` is born "none" in the database.
    const cru = await createIssue(projeto.id, ws.id, {
      name: "Não consigo emitir a folha",
      createdById: dono.id,
    });
    chamadoCruId = cru.id;

    await seedWorkflowRoles(prisma, ws.id);

    api = await subirApi({
      IA_REQUISITOS_URL: ia.base,
      IA_REQUISITOS_FORMATO: "aviao",
      IA_REQUISITOS_CHAVE: "chave-secreta-do-servidor",
      IA_REQUISITOS_MODELO: "qwen3.5-4b",
    });
  });

  afterAll(() => {
    api?.parar();
    ia.parar();
  });

  const cliente = () => apiClient(token, api.base);

  // ── The saved request has the fields ──────────────────────────────────────

  it("suggestion: the saved request sends entity, priority, due date and type", async () => {
    ia.limpar();
    const res = await cliente().post(caminhoSugestao(), pedidoDeSugestao());
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
    expect(ctx.tipo).toBe("correcao");
  });

  it("analysis: the same save route sends the same four fields", async () => {
    ia.limpar();
    const res = await cliente().post(caminhoAnalise(), pedidoDeAnalise());
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/analisar");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
    expect(ctx.tipo).toBe("correcao");
  });

  it("improvement: 'Melhorar com IA' sends the same four fields", async () => {
    ia.limpar();
    const res = await cliente().post(caminhoMelhoria(), pedidoDeMelhoria());
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/melhorar");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
    expect(ctx.tipo).toBe("correcao");
  });

  // ── The request that does not have them ───────────────────────────────────

  it("a request without entity, without due date and without label sends the fields as null", async () => {
    ia.limpar();
    const res = await cliente().post(caminhoSugestao(), pedidoDeSugestao({issue_id: chamadoCruId}));
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.entidade).toBeNull();
    expect(ctx.prazo).toBeNull();
    expect(ctx.tipo).toBeNull();
    // Absence of priority has a name in the selector: the database stores "none" by
    // default, and that is what the field shows to whoever opened the request.
    expect(ctx.prioridade).toBe("None");
  });

  it("without a request and without anything informed, the four fields go null", async () => {
    ia.limpar();
    const res = await cliente().post(caminhoSugestao(), pedidoDeSugestao({issue_id: null}));
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.entidade).toBeNull();
    expect(ctx.prioridade).toBeNull();
    expect(ctx.prazo).toBeNull();
    expect(ctx.tipo).toBeNull();
    // Absence is absence: no field missing from the body.
    expect(Object.keys(ctx)).toEqual(expect.arrayContaining(["entidade", "prioridade", "prazo", "tipo"]));
  });

  it("a value that is not a priority does not become a priority", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoSugestao(),
      pedidoDeSugestao({issue_id: null, contexto: {prioridade: "urgentíssimo", prazo: "semana que vem"}}),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.prioridade).toBeNull();
    expect(ctx.prazo).toBeNull();
  });

  // ── On creation, the screen is the one that informs ──────────────────────

  it("suggestion on creation: priority, due date, entity and type come from the modal", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoSugestao(),
      pedidoDeSugestao({
        campo: "descricao",
        issue_id: null,
        tipo: "melhoria",
        entity_id: entidadeId,
        contexto: {prioridade: "high", prazo: "2026-10-15"},
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.prioridade).toBe("High");
    expect(ctx.prazo).toBe("2026-10-15T00:00:00.000Z");
    expect(ctx.tipo).toBe("melhoria");
  });

  it("analysis on creation: the request does not exist yet and the fields come from the screen", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoAnalise(),
      pedidoDeAnalise({
        issue_id: null,
        tipo: "correcao",
        entity_id: entidadeId,
        contexto: {prioridade: "Low", prazo: "2026-11-20"},
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/analisar");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    // The screen can send the database key or the label it shows itself.
    expect(ctx.prioridade).toBe("Low");
    expect(ctx.prazo).toBe("2026-11-20T00:00:00.000Z");
    expect(ctx.tipo).toBe("correcao");
  });

  it("improvement without a request: what the screen knows becomes priority and due date", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoMelhoria(),
      pedidoDeMelhoria({
        issue_id: null,
        context: {priority: "medium", target_date: "2026-12-01"},
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/melhorar");
    expect(ctx.prioridade).toBe("Medium");
    expect(ctx.prazo).toBe("2026-12-01T00:00:00.000Z");
  });

  // ── With a saved request, the database wins ───────────────────────────────

  it("suggestion: the saved request wins over what the screen informed", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoSugestao(),
      pedidoDeSugestao({
        tipo: null,
        contexto: {prioridade: "low", prazo: "2030-01-01", entidade: "Prefeitura Inventada"},
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.tipo).toBe("correcao");
  });

  it("the type is the exception: said by the screen, that is the saying that counts", async () => {
    ia.limpar();
    // The label changed in the modal has not been stored yet; in the other three fields
    // the screen is a fallback, here it is the newest information that exists.
    const res = await cliente().post(caminhoSugestao(), pedidoDeSugestao({tipo: "melhoria"}));
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/sugerir");
    expect(ctx.tipo).toBe("melhoria");
    expect(ctx.prioridade).toBe("Urgent");
  });

  it("analysis: the saved request wins over what the screen informed", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoAnalise(),
      pedidoDeAnalise({contexto: {prioridade: "low", prazo: "2030-01-01", entidade: "Prefeitura Inventada"}}),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/analisar");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
    expect(ctx.entidade).toBe("Prefeitura de Içara");
  });

  it("improvement: the saved request wins over what the screen informed", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoMelhoria(),
      pedidoDeMelhoria({context: {priority: "low", target_date: "2030-01-01"}}),
    );
    expect(res.status).toBe(200);

    const ctx = ia.contextoDe("/melhorar");
    expect(ctx.prioridade).toBe("Urgent");
    expect(ctx.prazo).toBe(PRAZO_ISO);
  });

  it("a saved request without a due date still uses the due date chosen on the screen", async () => {
    ia.limpar();
    const res = await cliente().post(
      caminhoSugestao(),
      pedidoDeSugestao({issue_id: chamadoCruId, contexto: {prazo: "2027-03-05"}}),
    );
    expect(res.status).toBe(200);

    // Nothing has been stored yet; what the screen knows is the only information that exists.
    expect(ia.contextoDe("/sugerir").prazo).toBe("2027-03-05T00:00:00.000Z");
  });
});
