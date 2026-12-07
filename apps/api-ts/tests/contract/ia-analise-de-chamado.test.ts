/**
 * Requirements-gathering AI — the analysis of the issue at save time,
 * and the per-workspace configuration that turns each part on or off.
 *
 * Two things rule these tests, the same as in the neighboring
 * `ia-sugestao-de-requisito.test.ts`:
 *
 *  - **Nothing here touches the real AI service.** A local fake server
 *    (`Bun.serve`, port 0) plays the worker, answering in the four provider
 *    formats and knowing how to fail, be slow and return prose.
 *  - **The PROVIDER configuration lives in the server process**, so each
 *    scenario starts its own API instance pointing at the fake. The WORKSPACE
 *    configuration, on the other hand, lives in the database and is read on every
 *    call: turning it on and off requires no restart.
 *
 * What is covered: analysis with AI off on the server and off in the
 * workspace, AI with an error, slow AI, the four providers, each configuration
 * key, reading and writing the configuration with the right and wrong permission,
 * corrupted JSON in the database, analysis permission and the LGPD trail.
 */

import {afterAll, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import prisma from "@db";
import {
  addMember,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createLabel,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
  addLabelToIssue,
} from "@tests/helpers/factory";
import {cleanDb} from "@tests/helpers/setup";
import {CHAVE_CONFIG_IA, CONFIG_IA_PADRAO, type ConfigIaDoEspaco} from "@modules/ia-requisitos/configuracao";
import {seedWorkflowRoles} from "@utils/permissions";
import {saveAsset} from "@utils/storage";
import path from "path";

// ── Fake AI server ────────────────────────────────────────────────────────────

type ChamadaIa = {caminho: string; corpo: any; chave: string | null; autorizacao: string | null};

type ModoIa = "ok" | "erro" | "lento" | "prosa" | "sem-nota";

const SUGESTAO = "O sistema deve recalcular o total do rodapé somando apenas as linhas visíveis.";
const TEXTO_DO_PRINT = "Erro 500 ao salvar o lançamento";
/** How long the "lento" mode takes — well above any test timeout. */
const DEMORA_MS = 2500;

const BLOCOS = [
  {bloco: "Identification", percentual: 100, faltando: []},
  {bloco: "Numbers", percentual: 0, faltando: ["Falta um exemplo numérico mostrando a conta."]},
];
const PORQUES = ["Por que o total sai errado? Porque o filtro não exclui as linhas escondidas."];
const FEEDBACK = "Falta o exemplo numérico e um critério de aceite em DADO / QUANDO / ENTÃO.";
const SUGESTOES = ["DADO 3 linhas visíveis somando 300, QUANDO o filtro for aplicado, ENTÃO o rodapé deve exibir 300."];

/** What the native service returns: the score comes from its deterministic checklist. */
const ANALISE_NATIVA = {aceitacao: 62, blocos: BLOCOS, porques: PORQUES, feedback: FEEDBACK, sugestoes: SUGESTOES};
/**
 * What a generic model returns. The score comes on purpose wrong (99): for
 * whoever is not the native provider, it is DISCARDED and recalculated from the
 * blocks — (100 + 0) / 2 = 50 — otherwise the meter on screen would contradict the list below.
 */
const ANALISE_DO_MODELO = {...ANALISE_NATIVA, aceitacao: 99};
const ACEITACAO_DOS_BLOCOS = 50;

function iniciarIaFalsa() {
  const chamadas: ChamadaIa[] = [];
  let modo: ModoIa = "ok";

  /** The analysis rubric only travels in the prompt of whoever is not the native provider. */
  const pedeAnalise = (corpo: unknown) => JSON.stringify(corpo ?? {}).includes("Five whys");

  const RESPOSTA_POR_CAMINHO: Record<string, (analise: boolean) => unknown> = {
    // Native contract format: each route already returns everything ready.
    "/sugerir": () => ({sugestao: SUGESTAO, faltando: [], confianca: 0.82}),
    "/analisar": () => ANALISE_NATIVA,
    // OpenAI: JSON inside choices[0].message.content.
    "/v1/chat/completions": (analise) => ({
      choices: [{message: {role: "assistant", content: JSON.stringify(analise ? ANALISE_DO_MODELO : {sugestao: SUGESTAO})}}],
    }),
    // llama.cpp: JSON inside .content, wrapped in a code fence — which is
    // how the model usually answers in practice.
    "/completion": (analise) => ({
      content: "```json\n" + JSON.stringify(analise ? ANALISE_DO_MODELO : {sugestao: SUGESTAO}) + "\n```",
    }),
    // Ollama: JSON inside .message.content.
    "/api/chat": (analise) => ({
      message: {role: "assistant", content: JSON.stringify(analise ? ANALISE_DO_MODELO : {sugestao: SUGESTAO})},
    }),
  };

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const chave = req.headers.get("x-api-key");
      const autorizacao = req.headers.get("authorization");

      if (url.pathname === "/ocr") {
        await req.formData().catch(() => null);
        chamadas.push({caminho: "/ocr", corpo: null, chave, autorizacao});
        return Response.json({texto_extraido: TEXTO_DO_PRINT});
      }

      const corpo = await req.json().catch(() => ({}));
      chamadas.push({caminho: url.pathname, corpo, chave, autorizacao});

      if (modo === "erro") return new Response("modelo caiu", {status: 500});
      if (modo === "lento") await Bun.sleep(DEMORA_MS);
      if (modo === "prosa") {
        // Model that ignored the JSON request. An empty analysis is worth more than
        // an invented one, so the route has to discard this.
        return Response.json({choices: [{message: {content: "Claro! O chamado está ótimo."}}]});
      }
      if (modo === "sem-nota") {
        // The service analyzed but the checklist came up with no score. `null` is "I
        // have no score" — never zero, which on screen is something else.
        return Response.json({aceitacao: null, blocos: [], porques: [], feedback: FEEDBACK, sugestoes: []});
      }

      const monta = RESPOSTA_POR_CAMINHO[url.pathname];
      if (!monta) return new Response("caminho desconhecido", {status: 404});
      return Response.json(monta(url.pathname === "/analisar" || pedeAnalise(corpo)));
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

// ── API instances, one per provider configuration ─────────────────────────────

const RAIZ_API = path.resolve(import.meta.dir, "../..");

type ApiDeTeste = {base: string; parar: () => void};

async function portaLivre(): Promise<number> {
  const tampao = Bun.serve({port: 0, fetch: () => new Response("")});
  const porta = tampao.port;
  tampao.stop(true);
  if (!porta) throw new Error("Bun.serve não devolveu uma porta livre.");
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

describe("Issue analysis AI", () => {
  const ia = iniciarIaFalsa();
  const apis: Record<string, ApiDeTeste> = {};

  let workspaceId: string;
  let slug: string;
  let projetoId: string;
  let chamadoId: string;
  let token: string;
  let tokenAtendimento: string;
  let tokenVisualizador: string;
  let usuarioId: string;

  const caminho = () => `/workspaces/${slug}/ia/analise-de-chamado/`;
  const caminhoDaConfig = () => `/workspaces/${slug}/ia/configuracao/`;
  const caminhoDoFantasma = () => `/workspaces/${slug}/ia/sugestao-de-requisito/`;

  /** Full request, the way the modal sends it when clicking save. */
  const pedido = (extra: Record<string, unknown> = {}) => ({
    campo: "chamado",
    titulo: "[Folha] Total do rodapé diverge do somatório das linhas",
    descricao: "Ao filtrar por secretaria, o rodapé continua somando as linhas escondidas.",
    project_id: projetoId,
    issue_id: chamadoId,
    ...extra,
  });

  /** Stores the workspace configuration straight in the database — it is where the route reads from. */
  async function gravarConfig(valor: unknown) {
    await prisma.workspaceSetting.upsert({
      where: {workspaceId_key: {workspaceId, key: CHAVE_CONFIG_IA}},
      create: {workspaceId, key: CHAVE_CONFIG_IA, value: valor as any},
      update: {value: valor as any},
    });
  }

  async function configGravada(): Promise<unknown> {
    const registro = await prisma.workspaceSetting.findFirst({where: {workspaceId, key: CHAVE_CONFIG_IA}});
    return registro?.value;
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

    // A real image attachment in storage, so the OCR path also runs
    // end to end in the analysis (database → storage → /ocr → context).
    const arquivo = await prisma.fileAsset.create({
      data: {
        workspaceId: ws.id,
        projectId: projeto.id,
        entityType: 2,
        entityId: chamado.id,
        asset: "erro.png",
        size: 68,
        mimeType: "image/png",
        isUploaded: true,
        attributes: {name: "erro.png", type: "image/png"},
      },
    });
    await saveAsset(arquivo.id, new Blob([new Uint8Array(68)], {type: "image/png"}));
    await prisma.issueAttachment.create({
      data: {
        issueId: chamado.id,
        workspaceId: ws.id,
        projectId: projeto.id,
        asset: arquivo.id,
        attributes: {name: "erro.png", type: "image/png", size: 68},
      },
    });

    // Support (6) opens an issue through triage; Viewer (5) opens nothing.
    tokenAtendimento = (await createMemberWithToken(ws.id, 6, projeto.id, 6)).token;
    const visualizador = await createUser();
    tokenVisualizador = (await createApiToken(visualizador.id)).token;
    await addMember(ws.id, visualizador.id, 5, projeto.id, 5);

    await seedWorkflowRoles(prisma, ws.id);

    const comum = {IA_REQUISITOS_CHAVE: "chave-secreta-do-servidor", IA_REQUISITOS_MODELO: "qwen3.5-4b"};
    const [desligada, aviao, openai, llamacpp, ollama] = await Promise.all([
      subirApi("desligada", {IA_REQUISITOS_URL: ""}),
      subirApi("aviao", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "aviao", IA_REQUISITOS_TIMEOUT_MS: "800"}),
      subirApi("openai", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "openai"}),
      subirApi("llamacpp", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "llamacpp"}),
      subirApi("ollama", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "ollama"}),
    ]);
    Object.assign(apis, {desligada, aviao, openai, llamacpp, ollama});
  });

  afterAll(() => {
    for (const api of Object.values(apis)) api.parar();
    ia.parar();
  });

  // Each test starts from the factory state: the configuration lives in the database
  // and is read on every call, so one scenario cannot leak into the next.
  beforeEach(async () => {
    ia.limpar();
    await prisma.workspaceSetting.deleteMany({where: {workspaceId, key: CHAVE_CONFIG_IA}});
  });

  const cliente = (nome: string, chaveDeAcesso = token) => apiClient(chaveDeAcesso, apis[nome]!.base);

  // ── The AI may not be there ─────────────────────────────────────────────────

  it("without AI configured it responds 200 without a score and calls no one", async () => {
    const res = await cliente("desligada").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo).toMatchObject({aceitacao: null, blocos: [], porques: [], feedback: "", sugestoes: []});
    // Without a score the screen does not block, not even in `exigir` mode.
    expect(corpo.analisado).toBe(false);
    expect(ia.chamadas).toHaveLength(0);
  });

  it("AI with an error returns 200 without a score", async () => {
    ia.definirModo("erro");
    const res = await cliente("aviao").post(caminho(), pedido());
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({aceitacao: null, blocos: [], analisado: false});
    expect(ia.chamadas.some((c) => c.caminho === "/analisar")).toBe(true);
  });

  it("slow AI hits the timeout and returns 200 without a score", async () => {
    ia.definirModo("lento");
    const inicio = Date.now();
    const res = await cliente("aviao").post(caminho(), pedido());
    const decorrido = Date.now() - inicio;
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect((await res.json()).aceitacao).toBeNull();
    // Cut by the timeout (800 ms) and did not wait for the model (2.5 s).
    expect(decorrido).toBeLessThan(DEMORA_MS);
  });

  it("a service that returns aceitacao null does not become a zero score", async () => {
    ia.definirModo("sem-nota");
    const res = await cliente("aviao").post(caminho(), pedido());
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    const corpo = await res.json();
    // Zero would be "failed"; null is "I have no score" — and without a score nothing is blocked.
    expect(corpo.aceitacao).toBeNull();
    expect(corpo.analisado).toBe(false);
    // What came useful still reaches the screen.
    expect(corpo.feedback).toBe(FEEDBACK);
  });

  it("a model that answers prose instead of JSON does not become an analysis", async () => {
    ia.definirModo("prosa");
    const res = await cliente("openai").post(caminho(), pedido());
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({aceitacao: null, blocos: [], feedback: "", analisado: false});
  });

  // ── One provider per format ────────────────────────────────────────────────

  it("the aviao provider uses the contract's /analisar, authenticates with X-API-Key and respects the service's score", async () => {
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const corpo = await res.json();
    // The native provider's score comes from its deterministic checklist.
    expect(corpo.aceitacao).toBe(62);
    expect(corpo.analisado).toBe(true);
    expect(corpo.blocos).toEqual(BLOCOS);
    expect(corpo.porques).toEqual(PORQUES);
    expect(corpo.feedback).toBe(FEEDBACK);
    expect(corpo.sugestoes).toEqual(SUGESTOES);

    const chamada = ia.chamadas.find((c) => c.caminho === "/analisar")!;
    expect(chamada).toBeDefined();
    // The credential leaves the server, never the browser.
    expect(chamada.chave).toBe("chave-secreta-do-servidor");
    expect(chamada.corpo.campo).toBe("chamado");
    expect(chamada.corpo.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(chamada.corpo.descricao).toContain("rodapé continua somando as linhas escondidas");
    // The attachment arrives with the text extracted from the screenshot by the worker's /ocr.
    expect(chamada.corpo.contexto.anexos).toEqual([{nome: "erro.png", texto_extraido: TEXTO_DO_PRINT}]);
    expect(chamada.corpo.contexto.tipo).toBe("correcao");
    // Title and description already travel in the body: repeating them in the context would only duplicate.
    expect(chamada.corpo.contexto.titulo).toBeUndefined();
    expect(chamada.corpo.contexto.descricao).toBeUndefined();
  });

  it("the openai provider reads the analysis from choices[0].message.content and recalculates the score from the blocks", async () => {
    const res = await cliente("openai").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const corpo = await res.json();
    // The 99 the model sent is discarded: the score is the average of the blocks.
    expect(corpo.aceitacao).toBe(ACEITACAO_DOS_BLOCOS);
    expect(corpo.blocos).toEqual(BLOCOS);
    expect(corpo.feedback).toBe(FEEDBACK);

    const chamada = ia.chamadas.find((c) => c.caminho === "/v1/chat/completions")!;
    expect(chamada).toBeDefined();
    expect(chamada.autorizacao).toBe("Bearer chave-secreta-do-servidor");
    expect(chamada.corpo.model).toBe("qwen3.5-4b");
    // The Aula 18-3 methodology travels in the prompt for whoever is not the native model.
    expect(chamada.corpo.messages[0].content).toContain("Five whys");
    expect(chamada.corpo.messages[0].content).toContain("Acceptance criteria");
  });

  it("the llamacpp provider reads the analysis from .content, even inside a code fence", async () => {
    const res = await cliente("llamacpp").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).aceitacao).toBe(ACEITACAO_DOS_BLOCOS);
    expect(ia.chamadas.some((c) => c.caminho === "/completion")).toBe(true);
  });

  it("the ollama provider reads the analysis from .message.content", async () => {
    const res = await cliente("ollama").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).aceitacao).toBe(ACEITACAO_DOS_BLOCOS);

    const chamada = ia.chamadas.find((c) => c.caminho === "/api/chat")!;
    expect(chamada).toBeDefined();
    expect(chamada.corpo.format).toBe("json");
  });

  // ── Comment ────────────────────────────────────────────────────────────────

  it("in a comment the saved issue becomes context, and it is the comment that is analyzed", async () => {
    const res = await cliente("aviao").post(
      caminho(),
      pedido({campo: "comentario", titulo: undefined, descricao: undefined, comentario: "Continua acontecendo hoje."}),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).aceitacao).toBe(62);

    const enviado = ia.chamadas.find((c) => c.caminho === "/analisar")!.corpo;
    expect(enviado.campo).toBe("comentario");
    expect(enviado.comentario).toBe("Continua acontecendo hoje.");
    expect(enviado.contexto.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(enviado.contexto.descricao).toContain("rodapé continua somando as linhas escondidas");
    expect(enviado.contexto.comentarios).toEqual(["Acontece desde a atualização de terça."]);
  });

  it("nothing written does not become an AI call", async () => {
    const res = await cliente("aviao").post(caminho(), pedido({titulo: "", descricao: "   "}));
    expect(res.status).toBe(200);
    expect((await res.json()).analisado).toBe(false);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── Each key of the workspace configuration ────────────────────────────────

  it("analise_ativa: false turns the analysis off and does not call the AI", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, analise_ativa: false});
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({aceitacao: null, analisado: false});
    expect(ia.chamadas).toHaveLength(0);
  });

  it("analise_em_comentarios: false turns off only the comment; the issue keeps being analyzed", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, analise_em_comentarios: false});

    const comentario = await cliente("aviao").post(caminho(), pedido({campo: "comentario", comentario: "Continua."}));
    expect(comentario.status).toBe(200);
    expect((await comentario.json()).analisado).toBe(false);
    expect(ia.chamadas).toHaveLength(0);

    const chamado = await cliente("aviao").post(caminho(), pedido());
    expect(chamado.status).toBe(200);
    expect((await chamado.json()).aceitacao).toBe(62);
    expect(ia.chamadas.some((c) => c.caminho === "/analisar")).toBe(true);
  });

  it("fantasma_ativo: false turns off the ghost text without affecting the analysis", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, fantasma_ativo: false});

    const fantasma = await cliente("aviao").post(caminhoDoFantasma(), {
      campo: "descricao",
      texto_atual: "O total do rodapé ",
      cursor: 18,
      project_id: projetoId,
      issue_id: chamadoId,
    });
    expect(fantasma.status).toBe(200);
    expect((await fantasma.json()).sugestao).toBe("");
    expect(ia.chamadas).toHaveLength(0);

    const analise = await cliente("aviao").post(caminho(), pedido());
    expect(analise.status).toBe(200);
    expect((await analise.json()).aceitacao).toBe(62);
  });

  it("with the default configuration (nothing stored) both routes work", async () => {
    const analise = await cliente("aviao").post(caminho(), pedido());
    expect(analise.status).toBe(200);
    expect((await analise.json()).analisado).toBe(true);

    const fantasma = await cliente("aviao").post(caminhoDoFantasma(), {
      campo: "descricao",
      texto_atual: "O total do rodapé ",
      cursor: 18,
      project_id: projetoId,
      issue_id: chamadoId,
    });
    expect(fantasma.status).toBe(200);
    expect((await fantasma.json()).sugestao).toBe(SUGESTAO);
  });

  // ── Reading and writing the configuration ──────────────────────────────────

  it("any member reads the configuration, and with nothing stored the contract defaults come", async () => {
    const res = await cliente("aviao", tokenVisualizador).get(caminhoDaConfig());
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo).toMatchObject(CONFIG_IA_PADRAO as unknown as Record<string, unknown>);
    expect(corpo.modo).toBe("avisar");
    expect(corpo.minimo_aceitacao).toBe(70);
    // The screen needs to know whether a provider exists; the key and the address, never.
    expect(corpo.ia_disponivel).toBe(true);
    expect(JSON.stringify(corpo)).not.toContain("chave-secreta-do-servidor");
    expect(JSON.stringify(corpo)).not.toContain(new URL(ia.base).host);
  });

  it("with AI off on the server the read reports that there is no provider", async () => {
    const res = await cliente("desligada", tokenVisualizador).get(caminhoDaConfig());
    expect(res.status).toBe(200);
    expect((await res.json()).ia_disponivel).toBe(false);
  });

  it("whoever is not a workspace member cannot read the configuration", async () => {
    const estranho = await createUser();
    const tokenEstranho = (await createApiToken(estranho.id)).token;
    const res = await cliente("aviao", tokenEstranho).get(caminhoDaConfig());
    expect(res.status).toBe(403);
  });

  it("an administrator stores the configuration, and the write is partial", async () => {
    const res = await cliente("aviao").patch(caminhoDaConfig(), {modo: "exigir", minimo_aceitacao: 85});
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo.modo).toBe("exigir");
    expect(corpo.minimo_aceitacao).toBe(85);
    // What did not come in the body stays as it was.
    expect(corpo.analise_ativa).toBe(true);
    expect(corpo.mostrar_indicador).toBe(true);

    expect(await configGravada()).toMatchObject({modo: "exigir", minimo_aceitacao: 85});

    // And the next read returns what was stored.
    const lida = await cliente("aviao").get(caminhoDaConfig());
    expect((await lida.json()).modo).toBe("exigir");
  });

  it("whoever does not administer the workspace cannot store the configuration", async () => {
    const res = await cliente("aviao", tokenAtendimento).patch(caminhoDaConfig(), {analise_ativa: false});
    expect(res.status).toBe(403);
    expect(await configGravada()).toBeUndefined();
  });

  it("a value outside the agreed range does not go in: an invalid mode and an absurd percentage fall back to what holds", async () => {
    const res = await cliente("aviao").patch(caminhoDaConfig(), {
      modo: "explodir",
      minimo_aceitacao: 500,
      analise_ativa: "talvez",
    });
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo.modo).toBe("avisar");
    expect(corpo.minimo_aceitacao).toBe(100);
    expect(corpo.analise_ativa).toBe(true);
  });

  it("null in the PATCH is 'I did not touch this', not zero", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, minimo_aceitacao: 85});
    const res = await cliente("aviao").patch(caminhoDaConfig(), {minimo_aceitacao: null, modo: null});
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo.minimo_aceitacao).toBe(85);
    expect(corpo.modo).toBe("avisar");
  });

  it("the exigir mode does not make the route block anything: the screen blocks, and only with a score", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, modo: "exigir", minimo_aceitacao: 90});
    ia.definirModo("erro");
    const res = await cliente("aviao").post(caminho(), pedido());
    ia.definirModo("ok");

    // Service down in the strictest mode: still 200, and without a score.
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({aceitacao: null, analisado: false});
  });

  // ── Database with garbage ──────────────────────────────────────────────────

  it("corrupted JSON in the database breaks neither the read nor the analysis", async () => {
    // The column is Json, but nothing guarantees the content has our shape:
    // text that is not even JSON, text that becomes null, a bare number and a list.
    for (const lixo of ["{isso não é json", "null", 42, []]) {
      await gravarConfig(lixo);

      const lida = await cliente("aviao").get(caminhoDaConfig());
      expect(lida.status).toBe(200);
      expect(await lida.json()).toMatchObject(CONFIG_IA_PADRAO as unknown as Record<string, unknown>);

      const analise = await cliente("aviao").post(caminho(), pedido());
      expect(analise.status).toBe(200);
      expect((await analise.json()).aceitacao).toBe(62);
    }
  });

  it("a half configuration completes what is missing with the defaults", async () => {
    await gravarConfig({analise_ativa: false});
    const res = await cliente("aviao").get(caminhoDaConfig());
    expect(res.status).toBe(200);

    const corpo = (await res.json()) as ConfigIaDoEspaco;
    expect(corpo.analise_ativa).toBe(false);
    expect(corpo.fantasma_ativo).toBe(true);
    expect(corpo.modo).toBe("avisar");
    expect(corpo.minimo_aceitacao).toBe(70);
  });

  // ── Analysis permission ────────────────────────────────────────────────────

  it("whoever cannot open an issue in the project receives 403", async () => {
    const res = await cliente("aviao", tokenVisualizador).post(caminho(), pedido());
    expect(res.status).toBe(403);
    expect(ia.chamadas).toHaveLength(0);
  });

  it("Support, which opens an issue through triage, receives an analysis", async () => {
    const res = await cliente("aviao", tokenAtendimento).post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).aceitacao).toBe(62);
  });

  it("an invalid field is 400 and does not reach the AI", async () => {
    const res = await cliente("aviao").post(caminho(), pedido({campo: "titulo"}));
    expect(res.status).toBe(400);
    expect(ia.chamadas).toHaveLength(0);
  });

  it("without a project and without an issue it is 400, because there is no permission to check", async () => {
    const res = await cliente("aviao").post(caminho(), pedido({project_id: undefined, issue_id: undefined}));
    expect(res.status).toBe(400);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── LGPD trail ─────────────────────────────────────────────────────────────

  it("records in the trail that the issue left for analysis, without copying the content", async () => {
    await prisma.auditLog.deleteMany({where: {entityId: chamadoId}});

    const marco = new Date();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    // recordAudit is asynchronous on purpose: the write does not hold the response.
    const registro = await esperarAte(() =>
      prisma.auditLog.findFirst({
        // Anchored on the actor and the instant: recordAudit is fired without waiting,
        // so the previous test's write may arrive after the deleteMany.
        where: {entityId: chamadoId, action: "export", actorId: usuarioId, createdAt: {gte: marco}},
        orderBy: {createdAt: "desc"},
      }),
    );
    expect(registro).not.toBeNull();
    expect(registro!.entity).toBe("issue");
    expect(registro!.actorId).toBe(usuarioId);

    const meta = registro!.metadata as Record<string, unknown>;
    expect(meta.servico).toBe("ia-requisitos");
    // It is what separates the analysis from the ghost text on the Audit screen.
    expect(meta.operacao).toBe("analise");
    expect(meta.formato).toBe("aviao");
    expect(meta.destino).toBe(new URL(ia.base).host);
    expect(meta.campo).toBe("chamado");
    expect(meta.projeto_id).toBe(projetoId);
    expect(meta.chamado_id).toBe(chamadoId);
    expect(meta.caracteres_enviados).toBe(55 + 74);
    expect(meta.comentarios_enviados).toBe(1);
    expect(meta.anexos_enviados).toBe(1);
    expect(meta.anexos_com_texto).toBe(1);

    // The trail says it left; it is not a second copy of what left.
    const gravado = JSON.stringify({changes: registro!.changes, metadata: registro!.metadata});
    expect(gravado).not.toContain("Total do rodapé diverge");
    expect(gravado).not.toContain(TEXTO_DO_PRINT);
    expect(gravado).not.toContain("Acontece desde a atualização");
    // Nor the AI credential, which never leaves the server.
    expect(gravado).not.toContain("chave-secreta-do-servidor");
  });

  it("analysis off in the workspace generates no trail: nothing left the application", async () => {
    await gravarConfig({...CONFIG_IA_PADRAO, analise_ativa: false});
    await prisma.auditLog.deleteMany({where: {entityId: chamadoId}});

    const marco = new Date();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    await Bun.sleep(300);
    expect(
      await prisma.auditLog.count({where: {entityId: chamadoId, action: "export", createdAt: {gte: marco}}}),
    ).toBe(0);
  });
});
