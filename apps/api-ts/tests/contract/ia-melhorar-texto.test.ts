/**
 * "Improve with AI" — the button in the comment box and in the ticket description.
 *
 * The route is `POST /workspaces/:slug/ai-assistant/improve-text/` and it now has
 * two possible paths, in this order: the `AiProvider` registered by the
 * workspace and, in its absence, the requirement-gathering AI. Only when neither
 * exists does it go back to saying that no provider is configured.
 *
 * Since Part 3 of the contract the route **does not judge the proposal**: besides
 * `response`/`original`, it returns the guard's `avisos` and the `aceitacao`
 * score (before → after) so the screen can show the diff and the author can
 * decide. What the tests below enforce, then, is that nothing is vetoed, nothing
 * is invented and that "did not produce a proposal" does not look like success.
 *
 * As in the sibling AI tests:
 *
 *  - **Nothing here touches a real AI service.** Two local fake servers
 *    (`Bun.serve`, port 0) play the roles: one is the requirements service
 *    (speaks the four formats, knows how to fail, be slow and answer off-script)
 *    and the other is the registered provider, on the OpenAI protocol. There are
 *    two so that one can assert WHICH of them was called.
 *  - **The service configuration lives in the process**, so each format starts
 *    its own API instance pointing at the fake. The `AiProvider`, in turn, lives
 *    in the database and is created and deleted per test, without restarting
 *    anything.
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import prisma from "@db";
import {
  addMember,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createLabel,
  createProject,
  createUser,
  createWorkspace,
  addLabelToIssue,
  createMemberWithToken,
} from "@tests/helpers/factory";
import {cleanDb} from "@tests/helpers/setup";
import {CHAVE_CONFIG_IA, CONFIG_IA_PADRAO} from "@modules/ia-requisitos/configuracao";
import {seedWorkflowRoles} from "@utils/permissions";
import path from "path";

// ── Requirements AI service, fake ───────────────────────────────────────────

type ChamadaIa = {caminho: string; corpo: any; chave: string | null; autorizacao: string | null};

/**
 * `ok` answers as agreed; `erro`, `lento`, `html-cru` and `vazio` are the known
 * ways of going wrong. The last three are from Part 3 of the contract: the
 * proposal accompanied by the guard warnings and the before → after score, the
 * score that GETS WORSE and the service that honestly did not produce a proposal.
 */
type ModoIa = "ok" | "erro" | "lento" | "html-cru" | "vazio" | "com-avisos" | "nota-pior" | "sem-proposta";

const MELHORADO = "<p>O sistema deve somar no rodapé apenas as linhas visíveis do filtro.</p>";
/** The author's text, the same one the button sends — the "before" of the diff. */
const TEXTO = "<p>o total do rodape ta errado quando filtra por secretaria</p>";
/** Guard suspicions: they inform whoever will decide, they do not veto the proposal. */
const AVISOS = {perdidos: ["4.2.1", "R$ 340,00"], inventados: ["R$ 500,00"]};
/** The checklist score before and after — a reference next to the diff. */
const ACEITACAO = {antes: 12, depois: 68};
/** How long the "slow" mode takes — well above any test timeout. */
const DEMORA_MS = 2500;

/** The same response JSON, wrapped as a generic provider would return it. */
function comoModeloGenerico(carga: Record<string, unknown>) {
  return Response.json({choices: [{message: {role: "assistant", content: JSON.stringify(carga)}}]});
}

function iniciarIaFalsa() {
  const chamadas: ChamadaIa[] = [];
  let modo: ModoIa = "ok";

  /** The same improved text, wrapped the way each provider format does. */
  const RESPOSTA_POR_CAMINHO: Record<string, () => unknown> = {
    // Contract's native format: {"texto": "…", "mudou": true}.
    "/melhorar": () => ({texto: MELHORADO, mudou: true}),
    // OpenAI: the requested JSON inside choices[0].message.content.
    "/v1/chat/completions": () => ({
      choices: [{message: {role: "assistant", content: JSON.stringify({texto: MELHORADO})}}],
    }),
    // llama.cpp: inside .content, and in a code fence — as the model usually
    // answers for real.
    "/completion": () => ({content: "```json\n" + JSON.stringify({texto: MELHORADO}) + "\n```"}),
    // Ollama: inside .message.content.
    "/api/chat": () => ({message: {role: "assistant", content: JSON.stringify({texto: MELHORADO})}}),
  };

  /** What each failure mode responds, when it is not the happy path. */
  const RESPOSTA_POR_MODO: Partial<Record<ModoIa, (caminho: string) => Response>> = {
    erro: () => new Response("modelo caiu", {status: 500}),
    // Model that ignored the request for JSON and sent the HTML directly: it is
    // still what was asked for, so it has to count.
    "html-cru": (caminho) =>
      Response.json(
        caminho === "/melhorar" ? {texto: MELHORADO} : {choices: [{message: {content: MELHORADO}}]},
      ),
    // Response in the right shape and with nothing inside.
    vazio: (caminho) =>
      Response.json(caminho === "/melhorar" ? {texto: "", mudou: false} : {choices: [{message: {content: ""}}]}),
    // The proposal with what the native service knows how to produce alongside it.
    // The same JSON goes in the generic model's text — which has NO guard or
    // checklist, and therefore cannot pass those numbers along as if they were real.
    "com-avisos": (caminho) =>
      caminho === "/melhorar"
        ? Response.json({texto: MELHORADO, mudou: true, avisos: AVISOS, aceitacao: ACEITACAO})
        : comoModeloGenerico({texto: MELHORADO, avisos: AVISOS, aceitacao: ACEITACAO}),
    // The proposal that lowers the score. It is still a proposal: whoever wrote
    // it decides, not the server.
    "nota-pior": (caminho) =>
      caminho === "/melhorar"
        ? Response.json({texto: MELHORADO, mudou: true, aceitacao: {antes: 90, depois: 20}})
        : comoModeloGenerico({texto: MELHORADO}),
    // The service answered and was honest: it did not produce any proposal.
    "sem-proposta": (caminho) =>
      caminho === "/melhorar"
        ? Response.json({texto: TEXTO, mudou: false})
        : comoModeloGenerico({texto: TEXTO}),
  };

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const corpo = await req.json().catch(() => ({}));
      chamadas.push({
        caminho: url.pathname,
        corpo,
        chave: req.headers.get("x-api-key"),
        autorizacao: req.headers.get("authorization"),
      });

      if (modo === "lento") await Bun.sleep(DEMORA_MS);
      const doModo = RESPOSTA_POR_MODO[modo];
      if (doModo) return doModo(url.pathname);

      const monta = RESPOSTA_POR_CAMINHO[url.pathname];
      if (!monta) return new Response("caminho desconhecido", {status: 404});
      return Response.json(monta());
    },
  });

  return {
    base: `http://localhost:${servidor.port}`,
    chamadas,
    definirModo: (novo: ModoIa) => {
      modo = novo;
    },
    limpar: () => {
      chamadas.length = 0;
      modo = "ok" as ModoIa;
    },
    parar: () => servidor.stop(true),
  };
}

// ── Provider registered by the workspace (AiProvider), fake ──────────────────

const MELHORADO_PELO_CADASTRADO = "<p>Texto melhorado pelo provedor cadastrado no espaço.</p>";

function iniciarProvedorCadastrado() {
  const chamadas: {corpo: any; autorizacao: string | null}[] = [];
  let responder: () => Response = () =>
    Response.json({choices: [{message: {role: "assistant", content: MELHORADO_PELO_CADASTRADO}}]});

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      chamadas.push({corpo: await req.json().catch(() => ({})), autorizacao: req.headers.get("authorization")});
      return responder();
    },
  });

  return {
    base: `http://localhost:${servidor.port}`,
    chamadas,
    derrubar: () => {
      responder = () => new Response("provedor fora do ar", {status: 500});
    },
    /** For the case where the model returns exactly the text it received. */
    responderCom: (conteudo: string) => {
      responder = () => Response.json({choices: [{message: {content: conteudo}}]});
    },
    limpar: () => {
      chamadas.length = 0;
      responder = () => Response.json({choices: [{message: {content: MELHORADO_PELO_CADASTRADO}}]});
    },
    parar: () => servidor.stop(true),
  };
}

// ── API instances, one per configuration ─────────────────────────────────────

const RAIZ_API = path.resolve(import.meta.dir, "../..");

type ApiDeTeste = {base: string; parar: () => void};

async function portaLivre(): Promise<number> {
  const tampao = Bun.serve({port: 0, fetch: () => new Response("")});
  const porta = tampao.port;
  tampao.stop(true);
  return porta;
}

async function esperarSaude(porta: number, nome: string) {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    const ok = await fetch(`http://localhost:${porta}/api/v1/health/`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return;
    await Bun.sleep(100);
  }
  throw new Error(`A API de teste "${nome}" não subiu na porta ${porta}.`);
}

/** Starts an API with the scenario's AI configuration and waits for it to respond. */
async function subirApi(nome: string, configuracao: Record<string, string>): Promise<ApiDeTeste> {
  const porta = await portaLivre();
  const processo = Bun.spawn(["bun", "run", "src/index.ts"], {
    cwd: RAIZ_API,
    env: {...process.env, PORT: String(porta), ...configuracao},
    stdout: "pipe",
    stderr: "pipe",
  });
  await esperarSaude(porta, nome);
  return {base: `http://localhost:${porta}/api/v1`, parar: () => processo.kill()};
}

async function esperarAte<T>(fn: () => Promise<T | null>, tempoMs = 5000): Promise<T | null> {
  const limite = Date.now() + tempoMs;
  while (Date.now() < limite) {
    const valor = await fn();
    if (valor) return valor;
    await Bun.sleep(100);
  }
  return null;
}

// ── Scenario ──────────────────────────────────────────────────────────────────

describe("Improve with AI", () => {
  const ia = iniciarIaFalsa();
  const cadastrado = iniciarProvedorCadastrado();
  const apis: Record<string, ApiDeTeste> = {};

  let workspaceId: string;
  let slug: string;
  let projetoId: string;
  let chamadoId: string;
  let token: string;
  let tokenVisualizador: string;
  let usuarioId: string;

  const caminho = () => `/workspaces/${slug}/ai-assistant/improve-text/`;

  /** No warnings and no score — what a service without either produces. */
  const SEM_AVISOS = {perdidos: [], inventados: []};

  /** The request the way the button sends it today: only the text and what the screen knows. */
  const pedido = (extra: Record<string, unknown> = {}) => ({
    content: TEXTO,
    context: {
      issue_title: "[Folha] Total do rodapé diverge do somatório das linhas",
      project_name: "Recursos Humanos",
      previous_comments: ["Acontece desde a atualização de terça."],
    },
    ...extra,
  });

  /** The workspace's registered provider, on the OpenAI protocol. */
  async function cadastrarProvedor(extra: Record<string, unknown> = {}) {
    return prisma.aiProvider.create({
      data: {
        workspaceId,
        name: "Provedor do espaço",
        providerType: "openai",
        baseUrl: cadastrado.base,
        apiKey: "chave-do-provedor-cadastrado",
        defaultModel: "gpt-4o-mini",
        timeoutSecs: 5,
        isActive: true,
        isDefault: true,
        createdById: usuarioId,
        ...extra,
      },
    });
  }

  async function gravarConfig(valor: unknown) {
    await prisma.workspaceSetting.upsert({
      where: {workspaceId_key: {workspaceId, key: CHAVE_CONFIG_IA}},
      create: {workspaceId, key: CHAVE_CONFIG_IA, value: valor as any},
      update: {value: valor as any},
    });
  }

  beforeAll(async () => {
    await cleanDb();

    const dono = await createUser();
    usuarioId = dono.id;
    token = (await createApiToken(dono.id)).token;
    const ws = await createWorkspace(dono.id);
    workspaceId = ws.id;
    slug = ws.slug;

    const projeto = await createProject(ws.id, dono.id, {name: "Recursos Humanos"});
    projetoId = projeto.id;

    const entidade = await createEntity(ws.id, {name: "Prefeitura de Içara"});
    const chamado = await createIssue(projeto.id, ws.id, {
      name: "[Folha] Total do rodapé diverge do somatório das linhas",
      entityId: entidade.id,
      descriptionStripped: "Ao filtrar por secretaria, o rodapé continua somando as linhas escondidas.",
      createdById: dono.id,
    });
    chamadoId = chamado.id;

    const rotulo = await createLabel(projeto.id, ws.id, {name: "Correção"});
    await addLabelToIssue(chamado.id, rotulo.id, projeto.id, ws.id);

    await prisma.issueComment.create({
      data: {
        issueId: chamado.id,
        projectId: projeto.id,
        workspaceId: ws.id,
        actorId: dono.id,
        commentHtml: "<p>Acontece desde a atualização de terça.</p>",
        commentStripped: "Acontece desde a atualização de terça.",
      },
    });

    await createMemberWithToken(ws.id, 6, projeto.id, 6);
    const visualizador = await createUser();
    tokenVisualizador = (await createApiToken(visualizador.id)).token;
    await addMember(ws.id, visualizador.id, 5, projeto.id, 5);

    await seedWorkflowRoles(prisma, ws.id);

    const comum = {IA_REQUISITOS_CHAVE: "chave-secreta-do-servidor", IA_REQUISITOS_MODELO: "qwen3.5-4b"};
    const [desligada, aviao, openai, llamacpp, ollama] = await Promise.all([
      subirApi("desligada", {IA_REQUISITOS_URL: ""}),
      subirApi("aviao", {
        ...comum,
        IA_REQUISITOS_URL: ia.base,
        IA_REQUISITOS_FORMATO: "aviao",
        IA_REQUISITOS_TIMEOUT_MS: "800",
        // The improvement has its OWN ceiling and a much larger one: whoever
        // clicked is waiting, and the model writes the whole template. Without
        // fixing it here the "slow" scenario does not exceed any time and the
        // test stops proving anything.
        IA_REQUISITOS_MELHORIA_TIMEOUT_MS: "800",
      }),
      subirApi("openai", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "openai"}),
      subirApi("llamacpp", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "llamacpp"}),
      subirApi("ollama", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "ollama"}),
    ]);
    Object.assign(apis, {desligada, aviao, openai, llamacpp, ollama});
  });

  afterAll(() => {
    for (const api of Object.values(apis)) api.parar();
    ia.parar();
    cadastrado.parar();
  });

  // Each test starts from the factory state: the registered provider and the
  // workspace configuration live in the database and are read on every call.
  beforeEach(async () => {
    ia.limpar();
    cadastrado.limpar();
    await prisma.aiProvider.deleteMany({where: {workspaceId}});
    await prisma.workspaceSetting.deleteMany({where: {workspaceId, key: CHAVE_CONFIG_IA}});
  });

  afterEach(() => {
    ia.definirModo("ok");
  });

  const cliente = (nome: string, chaveDeAcesso = token) => apiClient(chaveDeAcesso, apis[nome]!.base);

  // ── Those who already have a registered provider feel no difference ─────────

  it("with AiProvider configured, it is the one that improves — the requirements AI is not even consulted", async () => {
    await cadastrarProvedor();

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    // `response` and `original` stay where they always were. The new fields come
    // empty: this path has no guard or checklist.
    expect(await res.json()).toEqual({
      response: MELHORADO_PELO_CADASTRADO,
      original: TEXTO,
      mudou: true,
      avisos: SEM_AVISOS,
      aceitacao: null,
    });

    // The workspace provider wins even with the requirements AI on and up.
    expect(ia.chamadas).toHaveLength(0);
    expect(cadastrado.chamadas).toHaveLength(1);
  });

  it("the usual prompt keeps going to the registered provider, with the screen context", async () => {
    await cadastrarProvedor();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const enviado = cadastrado.chamadas[0]!;
    expect(enviado.autorizacao).toBe("Bearer chave-do-provedor-cadastrado");
    expect(enviado.corpo.model).toBe("gpt-4o-mini");

    const sistema = enviado.corpo.messages[0].content;
    expect(sistema).toContain("MANDATORY RULES");
    expect(sistema).toContain("System/Project: Recursos Humanos");
    expect(sistema).toContain("Title: [Folha] Total do rodapé diverge do somatório das linhas");
    expect(sistema).toContain("Acontece desde a atualização de terça.");
    // The text to improve goes in the user message, without HTML.
    expect(enviado.corpo.messages[1].content).toContain("o total do rodape ta errado");
  });

  it("a registered provider that is down still returns 502, as before", async () => {
    await cadastrarProvedor();
    cadastrado.derrubar();

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(502);
    expect((await res.json()).detail).toContain("AI provider error");
    // There is no shortcut: failing at the workspace provider does not fall back to the requirements AI.
    expect(ia.chamadas).toHaveLength(0);
  });

  it("an inactive or non-default registered provider does not count: it is the requirements AI's turn", async () => {
    await cadastrarProvedor({isActive: false});

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);
    expect(cadastrado.chamadas).toHaveLength(0);
    expect(ia.chamadas.some((c) => c.caminho === "/melhorar")).toBe(true);
  });

  // ── Without a registered provider, the requirements AI does the improving ───

  it("without AiProvider, the button starts working through the requirements AI", async () => {
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    // Service that sent no warnings or score: empty lists and a null `aceitacao`.
    // Nothing is invented to fill the space, and the screen handles the absence.
    expect(await res.json()).toEqual({
      response: MELHORADO,
      original: TEXTO,
      mudou: true,
      avisos: SEM_AVISOS,
      aceitacao: null,
    });

    const chamada = ia.chamadas.find((c) => c.caminho === "/melhorar")!;
    expect(chamada).toBeDefined();
    // The credential comes from the server, never from the browser.
    expect(chamada.chave).toBe("chave-secreta-do-servidor");
    // Text and context — the methodology is the service's business, not the prompt's.
    expect(chamada.corpo.texto).toBe(TEXTO);
    expect(chamada.corpo.campo).toBe("comentario");
    expect(chamada.corpo.contexto.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(chamada.corpo.contexto.projeto).toBe("Recursos Humanos");
    expect(chamada.corpo.contexto.comentarios).toEqual(["Acontece desde a atualização de terça."]);
  });

  it("with the ticket informed, the context comes from the database and not from what the screen said", async () => {
    const res = await cliente("aviao").post(
      caminho(),
      pedido({
        project_id: projetoId,
        issue_id: chamadoId,
        context: {issue_title: "título inventado pela tela", project_name: "projeto inventado"},
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.chamadas.find((c) => c.caminho === "/melhorar")!.corpo.contexto;
    expect(ctx.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(ctx.projeto).toBe("Recursos Humanos");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.tipo).toBe("correcao");
    expect(ctx.comentarios).toEqual(["Acontece desde a atualização de terça."]);
  });

  it("improving the description, the context does not return the description itself back", async () => {
    const res = await cliente("aviao").post(
      caminho(),
      pedido({campo: "descricao", project_id: projetoId, issue_id: chamadoId}),
    );
    expect(res.status).toBe(200);

    const enviado = ia.chamadas.find((c) => c.caminho === "/melhorar")!.corpo;
    expect(enviado.campo).toBe("descricao");
    expect(enviado.contexto.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(enviado.contexto.descricao).toBeUndefined();
  });

  it("whoever cannot open a ticket in the informed project receives 403", async () => {
    const res = await cliente("aviao", tokenVisualizador).post(
      caminho(),
      pedido({project_id: projetoId, issue_id: chamadoId}),
    );
    expect(res.status).toBe(403);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── One provider per format ─────────────────────────────────────────────────

  it("the openai provider reads the text from choices[0].message.content", async () => {
    const res = await cliente("openai").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);

    const chamada = ia.chamadas.find((c) => c.caminho === "/v1/chat/completions")!;
    expect(chamada).toBeDefined();
    expect(chamada.autorizacao).toBe("Bearer chave-secreta-do-servidor");
    expect(chamada.corpo.model).toBe("qwen3.5-4b");
    // For whoever is not the native model, the Aula 18-3 ruler travels in the prompt.
    expect(chamada.corpo.messages[0].content).toContain("GIVEN / WHEN / THEN");
    expect(chamada.corpo.messages[1].content).toContain("Text to improve:");
  });

  it("the llamacpp provider reads the text from .content, even inside a code fence", async () => {
    const res = await cliente("llamacpp").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);
    expect(ia.chamadas.some((c) => c.caminho === "/completion")).toBe(true);
  });

  it("the ollama provider reads the text from .message.content", async () => {
    const res = await cliente("ollama").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);

    const chamada = ia.chamadas.find((c) => c.caminho === "/api/chat")!;
    expect(chamada).toBeDefined();
    expect(chamada.corpo.format).toBe("json");
  });

  it("a model that answers the HTML directly, without the requested JSON, still delivers the text", async () => {
    ia.definirModo("html-cru");
    const res = await cliente("openai").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);
  });

  it("in non-native formats the new fields come absent, and absent they stay", async () => {
    for (const formato of ["openai", "llamacpp", "ollama"]) {
      const res = await cliente(formato).post(caminho(), pedido());
      expect(res.status).toBe(200);

      const corpo = await res.json();
      expect(corpo.response).toBe(MELHORADO);
      expect(corpo.original).toBe(TEXTO);
      expect(corpo.avisos).toEqual(SEM_AVISOS);
      expect(corpo.aceitacao).toBeNull();
    }
  });

  it("warnings and score that a generic model wrote do not become the service's account", async () => {
    ia.definirModo("com-avisos");
    const corpo = await (await cliente("openai").post(caminho(), pedido())).json();

    // The proposal is delivered — it is what the user asked for.
    expect(corpo.response).toBe(MELHORADO);
    // But guard and checklist are the native service's accounts, not an LLM's
    // opinion: an invented number next to the text misleads more than its absence.
    expect(corpo.avisos).toEqual(SEM_AVISOS);
    expect(corpo.aceitacao).toBeNull();
  });

  // ── The author decides: the route delivers, it does not judge ───────────────

  it("the guard warnings and the before → after score arrive with the proposal", async () => {
    ia.definirModo("com-avisos");
    const res = await cliente("aviao").post(caminho(), pedido());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      // The author's text and the AI's, both, so the screen can show them side by side.
      response: MELHORADO,
      original: TEXTO,
      mudou: true,
      avisos: {perdidos: ["4.2.1", "R$ 340,00"], inventados: ["R$ 500,00"]},
      aceitacao: {antes: 12, depois: 68},
    });
  });

  it("a suspected invented datum does NOT veto the proposal: it arrives whole", async () => {
    ia.definirModo("com-avisos");
    const corpo = await (await cliente("aviao").post(caminho(), pedido())).json();

    // The defect that Part 3 fixes was exactly this: the guard vetoed, the route
    // returned the text intact and still said it had improved.
    expect(corpo.avisos.inventados).toEqual(["R$ 500,00"]);
    expect(corpo.response).toBe(MELHORADO);
    expect(corpo.response).not.toBe(TEXTO);
    expect(corpo.mudou).toBe(true);
  });

  it("a score that GETS WORSE is also delivered: the scale is information, not a verdict", async () => {
    ia.definirModo("nota-pior");
    const corpo = await (await cliente("aviao").post(caminho(), pedido())).json();

    expect(corpo.aceitacao).toEqual({antes: 90, depois: 20});
    expect(corpo.response).toBe(MELHORADO);
    expect(corpo.mudou).toBe(true);
    // Neither "already good" (high before) nor "got worse" (low after) discard
    // the proposal: no judgment lives in the server.
    expect(corpo.detail).toBeUndefined();
  });

  it("a service without a proposal responds 200 saying so, without pretending it improved", async () => {
    ia.definirModo("sem-proposta");
    const res = await cliente("aviao").post(caminho(), pedido());

    expect(res.status).toBe(200);
    const corpo = await res.json();
    // Distinguishable from success without comparing texts: `mudou` is false and
    // comes accompanied by the reason, spelled out.
    expect(corpo.mudou).toBe(false);
    expect(corpo.detail).toBe("The AI did not propose any change for this text.");
    expect(corpo.original).toBe(TEXTO);
    expect(corpo.avisos).toEqual(SEM_AVISOS);
    expect(corpo.aceitacao).toBeNull();
  });

  it("a generic model that returns the same text is also 'no change proposed'", async () => {
    ia.definirModo("sem-proposta");
    const corpo = await (await cliente("openai").post(caminho(), pedido())).json();

    expect(corpo.mudou).toBe(false);
    expect(corpo.detail).toBe("The AI did not propose any change for this text.");
  });

  it("a registered provider that returns the same text is not announced as an improvement", async () => {
    await cadastrarProvedor();
    cadastrado.responderCom(TEXTO);

    const corpo = await (await cliente("aviao").post(caminho(), pedido())).json();
    expect(corpo.mudou).toBe(false);
    expect(corpo.detail).toBe("The AI did not propose any change for this text.");
    // The author's text remains in the response: nobody loses what they wrote.
    expect(corpo.original).toBe(TEXTO);
  });

  // ── No provider, and the workspace configuration ────────────────────────────

  it("without AiProvider and without requirements AI, it is the usual 400", async () => {
    const res = await cliente("desligada").post(caminho(), pedido());
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe(
      "No AI provider configured. Go to Settings → AI Providers.",
    );
    expect(ia.chamadas).toHaveLength(0);
  });

  it("with improvement off in the workspace configuration, the route goes back to the old behavior", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, melhoria_ativa: false});

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toContain("No AI provider configured");
    expect(ia.chamadas).toHaveLength(0);
  });

  it("turning off ghost text and analysis does not turn off the button", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, fantasma_ativo: false, analise_ativa: false});

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO);
  });

  it("with improvement off but AiProvider registered, the workspace provider still applies", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, melhoria_ativa: false});
    await cadastrarProvedor();

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).response).toBe(MELHORADO_PELO_CADASTRADO);
  });

  it("empty text is 400 and reaches no provider", async () => {
    await cadastrarProvedor();
    const res = await cliente("aviao").post(caminho(), pedido({content: "<p></p>"}));
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe("No text to improve.");
    expect(cadastrado.chamadas).toHaveLength(0);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── The requirements AI may fail ────────────────────────────────────────────

  it("a requirements service with an error returns 502 with a readable warning", async () => {
    ia.definirModo("erro");
    const res = await cliente("aviao").post(caminho(), pedido());

    expect(res.status).toBe(502);
    expect((await res.json()).detail).toContain("did not return an improved text");
    expect(ia.chamadas.some((c) => c.caminho === "/melhorar")).toBe(true);
  });

  it("a slow requirements service exceeds the timeout and does not hold up whoever clicked", async () => {
    ia.definirModo("lento");
    const inicio = Date.now();
    const res = await cliente("aviao").post(caminho(), pedido());
    const decorrido = Date.now() - inicio;

    expect(res.status).toBe(502);
    // It cut off at the timeout (800 ms) and did not wait for the model (2.5 s).
    expect(decorrido).toBeLessThan(DEMORA_MS);
  });

  it("a service that returns empty text does not replace what the person wrote", async () => {
    ia.definirModo("vazio");
    const res = await cliente("aviao").post(caminho(), pedido());

    expect(res.status).toBe(502);
    const corpo = await res.json();
    expect(corpo.response).toBeUndefined();
    expect(corpo.detail).toContain("did not return an improved text");
  });

  // ── LGPD trail ──────────────────────────────────────────────────────────────

  /** The text-leaving event written after `marco`, for this workspace. */
  async function trilhaDeSaida(marco: Date) {
    return esperarAte(() =>
      prisma.auditLog.findFirst({
        where: {workspaceId, action: "export", actorId: usuarioId, createdAt: {gte: marco}},
        orderBy: {createdAt: "desc"},
      }),
    );
  }

  it("records in the trail that the text left through the requirements AI, without copying the text", async () => {
    await prisma.auditLog.deleteMany({where: {workspaceId}});
    const marco = new Date();

    const res = await cliente("aviao").post(caminho(), pedido({project_id: projetoId, issue_id: chamadoId}));
    expect(res.status).toBe(200);

    const registro = await trilhaDeSaida(marco);
    expect(registro).not.toBeNull();
    expect(registro!.entity).toBe("issue");
    expect(registro!.entityId).toBe(chamadoId);

    const meta = registro!.metadata as Record<string, unknown>;
    expect(meta.servico).toBe("ia-requisitos");
    expect(meta.operacao).toBe("melhoria");
    expect(meta.formato).toBe("aviao");
    expect(meta.destino).toBe(new URL(ia.base).host);
    expect(meta.campo).toBe("comentario");
    expect(meta.projeto_id).toBe(projetoId);
    expect(meta.chamado_id).toBe(chamadoId);
    expect(meta.caracteres_enviados).toBe(TEXTO.length);
    expect(meta.comentarios_enviados).toBe(1);

    // The trail says it left; it is not a second copy of what left.
    const gravado = JSON.stringify({changes: registro!.changes, metadata: registro!.metadata});
    expect(gravado).not.toContain("o total do rodape ta errado");
    expect(gravado).not.toContain("Acontece desde a atualização");
    expect(gravado).not.toContain("chave-secreta-do-servidor");
  });

  it("the registered provider also leaves a trail, and the text does not go with it", async () => {
    await cadastrarProvedor();
    await prisma.auditLog.deleteMany({where: {workspaceId}});
    const marco = new Date();

    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const registro = await trilhaDeSaida(marco);
    expect(registro).not.toBeNull();
    // With no ticket or project informed, the event stays in the workspace.
    expect(registro!.entity).toBe("workspace");
    expect(registro!.entityId).toBe(workspaceId);

    const meta = registro!.metadata as Record<string, unknown>;
    expect(meta.servico).toBe("ai-provider");
    expect(meta.operacao).toBe("melhoria");
    expect(meta.formato).toBe("openai");
    expect(meta.destino).toBe(new URL(cadastrado.base).host);

    const gravado = JSON.stringify({changes: registro!.changes, metadata: registro!.metadata});
    expect(gravado).not.toContain("o total do rodape ta errado");
    expect(gravado).not.toContain("chave-do-provedor-cadastrado");
  });

  it("with no provider at all there is nothing to record: nothing left the application", async () => {
    await prisma.auditLog.deleteMany({where: {workspaceId}});
    const marco = new Date();

    const res = await cliente("desligada").post(caminho(), pedido());
    expect(res.status).toBe(400);

    await Bun.sleep(300);
    expect(await prisma.auditLog.count({where: {workspaceId, action: "export", createdAt: {gte: marco}}})).toBe(0);
  });
});
