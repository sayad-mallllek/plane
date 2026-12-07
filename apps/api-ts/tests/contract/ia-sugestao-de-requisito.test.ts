/**
 * Requirement-gathering AI — the ticket editor's "ghost text".
 *
 * Two things rule these tests:
 *
 *  - **Nothing here touches the real AI service.** A local fake server
 *    (`Bun.serve`, port 0) plays the worker — the same resource the chat tests
 *    use for Z-API (`apps/chat-backend/tests/helpers/harness.ts`). It answers in
 *    the four provider formats and knows how to fail, be slow and return prose
 *    instead of JSON.
 *  - **The configuration lives in the server process**, so each scenario starts
 *    its own API instance (~0.4 s) pointing at the fake, with that scenario's
 *    format and timeout. That is what allows testing "AI off" and "AI on" in the
 *    same file.
 *
 * What is covered: feature off, nonexistent format, AI with an error, slow AI,
 * the four providers, a model that does not return JSON, context assembly
 * (including an attachment with extracted text), permission and LGPD trail.
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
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
import {seedWorkflowRoles} from "@utils/permissions";
import {saveAsset} from "@utils/storage";
import path from "path";

// ── Fake AI server ──────────────────────────────────────────────────────────

type ChamadaIa = {
  caminho: string;
  corpo: any;
  chave: string | null;
  autorizacao: string | null;
  nomeArquivo?: string;
};

type ModoIa = "ok" | "erro" | "lento" | "prosa";

const SUGESTAO = "O sistema deve recalcular o total do rodapé somando apenas as linhas visíveis.";
const FALTANDO = [{bloco: "Numbers", item: "Falta um exemplo numérico com a conta."}];
const TEXTO_DO_PRINT = "Erro 500 ao salvar o lançamento";
/** How long the "slow" mode takes — well above any test timeout. */
const DEMORA_MS = 2500;

function iniciarIaFalsa() {
  const chamadas: ChamadaIa[] = [];
  let modo: ModoIa = "ok";

  /** The same content, wrapped the way each provider format does. */
  const RESPOSTA_POR_CAMINHO: Record<string, () => unknown> = {
    // Contract's native format: it already comes with `faltando` and `confianca`.
    "/sugerir": () => ({sugestao: SUGESTAO, faltando: FALTANDO, confianca: 0.82}),
    // OpenAI: JSON inside choices[0].message.content.
    "/v1/chat/completions": () => ({
      choices: [{message: {role: "assistant", content: JSON.stringify({sugestao: SUGESTAO, faltando: FALTANDO})}}],
    }),
    // llama.cpp: JSON inside .content — wrapped in a code fence, which is how
    // the model usually answers for real.
    "/completion": () => ({
      content: "```json\n" + JSON.stringify({sugestao: SUGESTAO, faltando: FALTANDO}) + "\n```",
    }),
    // Ollama: JSON inside .message.content.
    "/api/chat": () => ({message: {role: "assistant", content: JSON.stringify({sugestao: SUGESTAO, faltando: FALTANDO})}}),
  };

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const chave = req.headers.get("x-api-key");
      const autorizacao = req.headers.get("authorization");

      if (url.pathname === "/ocr") {
        const form = await req.formData().catch(() => null);
        const arquivo = form?.get("arquivo");
        chamadas.push({
          caminho: "/ocr",
          corpo: null,
          chave,
          autorizacao,
          nomeArquivo: arquivo instanceof File ? arquivo.name : undefined,
        });
        return Response.json({texto_extraido: TEXTO_DO_PRINT});
      }

      const corpo = await req.json().catch(() => ({}));
      chamadas.push({caminho: url.pathname, corpo, chave, autorizacao});

      if (modo === "erro") return new Response("modelo caiu", {status: 500});
      if (modo === "lento") await Bun.sleep(DEMORA_MS);
      if (modo === "prosa") {
        // Model that ignored the request for JSON. An empty suggestion is worth
        // more than a wrong suggestion, so the route has to discard this.
        return Response.json({choices: [{message: {content: "Claro! Posso ajudar com esse chamado."}}]});
      }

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

describe("requirement suggestion AI", () => {
  const ia = iniciarIaFalsa();
  const apis: Record<string, ApiDeTeste> = {};

  let slug: string;
  let projetoId: string;
  let chamadoId: string;
  let token: string;
  let tokenAtendimento: string;
  let tokenVisualizador: string;
  let usuarioId: string;

  const caminho = () => `/workspaces/${slug}/ia/sugestao-de-requisito/`;

  /** Complete request, the way the comment box sends it. */
  const pedido = (extra: Record<string, unknown> = {}) => ({
    campo: "comentario",
    texto_atual: "O total do rodapé está errado quando ",
    cursor: 35,
    project_id: projetoId,
    issue_id: chamadoId,
    ...extra,
  });

  beforeAll(async () => {
    await cleanDb();

    const dono = await createUser();
    usuarioId = dono.id;
    token = (await createApiToken(dono.id)).token;
    const ws = await createWorkspace(dono.id);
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

    // The ticket type comes from the label, as in the rest of the fork.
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

    // Attachment with a real image in storage, so the OCR path runs end to end
    // (database → storage → /ocr → context).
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

    // Service (6) opens a ticket through triage; Viewer (5) opens nothing.
    tokenAtendimento = (await createMemberWithToken(ws.id, 6, projeto.id, 6)).token;
    const visualizador = await createUser();
    tokenVisualizador = (await createApiToken(visualizador.id)).token;
    await addMember(ws.id, visualizador.id, 5, projeto.id, 5);

    await seedWorkflowRoles(prisma, ws.id);

    const comum = {IA_REQUISITOS_CHAVE: "chave-secreta-do-servidor", IA_REQUISITOS_MODELO: "qwen3.5-4b"};
    const [desligada, aviao, openai, llamacpp, ollama, invalida] = await Promise.all([
      subirApi("desligada", {IA_REQUISITOS_URL: ""}),
      subirApi("aviao", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "aviao", IA_REQUISITOS_TIMEOUT_MS: "800"}),
      subirApi("openai", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "openai"}),
      subirApi("llamacpp", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "llamacpp"}),
      subirApi("ollama", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "ollama"}),
      subirApi("invalida", {...comum, IA_REQUISITOS_URL: ia.base, IA_REQUISITOS_FORMATO: "disquete"}),
    ]);
    Object.assign(apis, {desligada, aviao, openai, llamacpp, ollama, invalida});
  });

  afterAll(() => {
    for (const api of Object.values(apis)) api.parar();
    ia.parar();
  });

  const cliente = (nome: string, chaveDeAcesso = token) => apiClient(chaveDeAcesso, apis[nome]!.base);

  // ── The AI may not be there ─────────────────────────────────────────────────

  it("without AI configured it responds 200 with an empty suggestion and calls nobody", async () => {
    ia.limpar();
    const res = await cliente("desligada").post(caminho(), pedido());
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo.sugestao).toBe("");
    expect(corpo.faltando).toEqual([]);
    expect(ia.chamadas).toHaveLength(0);
  });

  it("a nonexistent provider format does not crash the server: 200 empty and no call", async () => {
    ia.limpar();
    const res = await cliente("invalida").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe("");
    expect(ia.chamadas).toHaveLength(0);
  });

  it("AI with an error returns 200 with an empty suggestion", async () => {
    ia.limpar();
    ia.definirModo("erro");
    const res = await cliente("aviao").post(caminho(), pedido());
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({sugestao: "", faltando: []});
    expect(ia.chamadas.some((c) => c.caminho === "/sugerir")).toBe(true);
  });

  it("slow AI exceeds the timeout and returns 200 with an empty suggestion", async () => {
    ia.limpar();
    ia.definirModo("lento");
    const inicio = Date.now();
    const res = await cliente("aviao").post(caminho(), pedido());
    const decorrido = Date.now() - inicio;
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe("");
    // It cut off at the timeout (800 ms) and did not wait for the model (2.5 s).
    expect(decorrido).toBeLessThan(DEMORA_MS);
  });

  // ── One provider per format ─────────────────────────────────────────────────

  it("the aviao provider uses the contract's /sugerir and authenticates with X-API-Key", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const corpo = await res.json();
    expect(corpo.sugestao).toBe(SUGESTAO);
    expect(corpo.faltando).toEqual(FALTANDO);
    expect(corpo.confianca).toBe(0.82);

    const chamada = ia.chamadas.find((c) => c.caminho === "/sugerir")!;
    expect(chamada).toBeDefined();
    // The credential comes from the server, never from the browser.
    expect(chamada.chave).toBe("chave-secreta-do-servidor");
  });

  it("the openai provider reads the suggestion from choices[0].message.content", async () => {
    ia.limpar();
    const res = await cliente("openai").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe(SUGESTAO);

    const chamada = ia.chamadas.find((c) => c.caminho === "/v1/chat/completions")!;
    expect(chamada).toBeDefined();
    expect(chamada.autorizacao).toBe("Bearer chave-secreta-do-servidor");
    expect(chamada.corpo.model).toBe("qwen3.5-4b");
    // The methodology from Aula 18-3 travels in the prompt for whoever is not the native model.
    expect(chamada.corpo.messages[0].content).toContain("GIVEN / WHEN / THEN");
  });

  it("the llamacpp provider reads the suggestion from .content, even inside a code fence", async () => {
    ia.limpar();
    const res = await cliente("llamacpp").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe(SUGESTAO);
    expect(ia.chamadas.some((c) => c.caminho === "/completion")).toBe(true);
  });

  it("the ollama provider reads the suggestion from .message.content", async () => {
    ia.limpar();
    const res = await cliente("ollama").post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe(SUGESTAO);

    const chamada = ia.chamadas.find((c) => c.caminho === "/api/chat")!;
    expect(chamada).toBeDefined();
    expect(chamada.corpo.format).toBe("json");
  });

  it("a model that answers prose instead of JSON does not become a suggestion", async () => {
    ia.limpar();
    ia.definirModo("prosa");
    const res = await cliente("openai").post(caminho(), pedido());
    ia.definirModo("ok");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({sugestao: "", faltando: []});
  });

  // ── Context ─────────────────────────────────────────────────────────────────

  it("assembles the ticket context: type, project, entity, title, description, comments and attachments", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    const enviado = ia.chamadas.find((c) => c.caminho === "/sugerir")!.corpo;
    expect(enviado.campo).toBe("comentario");
    expect(enviado.texto_atual).toBe("O total do rodapé está errado quando ");
    expect(enviado.cursor).toBe(35);

    const ctx = enviado.contexto;
    expect(ctx.tipo).toBe("correcao");
    expect(ctx.projeto).toBe("Recursos Humanos");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
    expect(ctx.descricao).toContain("rodapé continua somando as linhas escondidas");
    expect(ctx.comentarios).toEqual(["Acontece desde a atualização de terça."]);

    // The attachment arrives with the text extracted from the screenshot by the worker's /ocr.
    expect(ctx.anexos).toEqual([{nome: "erro.png", texto_extraido: TEXTO_DO_PRINT}]);
    expect(ia.chamadas.find((c) => c.caminho === "/ocr")?.nomeArquivo).toBe("erro.png");
  });

  it("while writing the title, the context does not return the title itself back", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido({campo: "titulo", texto_atual: "[Folha] ", cursor: 8}));
    expect(res.status).toBe(200);

    const ctx = ia.chamadas.find((c) => c.caminho === "/sugerir")!.corpo.contexto;
    expect(ctx.titulo).toBeUndefined();
    expect(ctx.descricao).toBeUndefined();
    expect(ctx.projeto).toBe("Recursos Humanos");
  });

  it("a still-nonexistent ticket sends the type and entity informed by the screen", async () => {
    ia.limpar();
    const entidade = await prisma.entity.findFirstOrThrow({where: {name: "Prefeitura de Içara"}});
    const res = await cliente("aviao").post(
      caminho(),
      pedido({campo: "descricao", issue_id: null, tipo: "melhoria", entity_id: entidade.id}),
    );
    expect(res.status).toBe(200);

    const ctx = ia.chamadas.find((c) => c.caminho === "/sugerir")!.corpo.contexto;
    expect(ctx.tipo).toBe("melhoria");
    expect(ctx.entidade).toBe("Prefeitura de Içara");
    expect(ctx.comentarios).toEqual([]);
    expect(ctx.anexos).toEqual([]);
  });

  it("in the new ticket modal, what is on the screen becomes context", async () => {
    ia.limpar();
    // There is no saved ticket yet: title and description only exist in the browser.
    const res = await cliente("aviao").post(
      caminho(),
      pedido({
        campo: "comentario",
        issue_id: null,
        contexto: {
          projeto: "ignorado, o banco manda",
          entidade: "Prefeitura de Criciúma",
          titulo: "[Folha] Rodapé soma linha filtrada",
          descricao: "Some 3 linhas visíveis mas o rodapé traz 7.",
          comentarios: ["primeiro relato por telefone"],
          tipo: "correcao",
        },
      }),
    );
    expect(res.status).toBe(200);

    const ctx = ia.chamadas.find((c) => c.caminho === "/sugerir")!.corpo.contexto;
    expect(ctx.titulo).toBe("[Folha] Rodapé soma linha filtrada");
    expect(ctx.descricao).toBe("Some 3 linhas visíveis mas o rodapé traz 7.");
    expect(ctx.comentarios).toEqual(["primeiro relato por telefone"]);
    expect(ctx.entidade).toBe("Prefeitura de Criciúma");
    expect(ctx.tipo).toBe("correcao");
    // The saved record is the source of truth: the project name comes from the database.
    expect(ctx.projeto).toBe("Recursos Humanos");
  });

  it("the saved ticket wins over what the screen sent", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido({contexto: {titulo: "título inventado pela tela"}}));
    expect(res.status).toBe(200);

    const ctx = ia.chamadas.find((c) => c.caminho === "/sugerir")!.corpo.contexto;
    expect(ctx.titulo).toBe("[Folha] Total do rodapé diverge do somatório das linhas");
  });

  it("with only issue_id the project is discovered and the permission still applies", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido({project_id: undefined}));
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe(SUGESTAO);
  });

  it("without project and without ticket it is 400, because there is no permission to check", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido({project_id: undefined, issue_id: undefined}));
    expect(res.status).toBe(400);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── Permission ──────────────────────────────────────────────────────────────

  it("whoever cannot open a ticket in the project receives 403", async () => {
    ia.limpar();
    const res = await cliente("aviao", tokenVisualizador).post(caminho(), pedido());
    expect(res.status).toBe(403);
    expect(ia.chamadas).toHaveLength(0);
  });

  it("Service, which opens a ticket through triage, receives a suggestion", async () => {
    ia.limpar();
    const res = await cliente("aviao", tokenAtendimento).post(caminho(), pedido());
    expect(res.status).toBe(200);
    expect((await res.json()).sugestao).toBe(SUGESTAO);
  });

  it("an invalid field is 400 and does not reach the AI", async () => {
    ia.limpar();
    const res = await cliente("aviao").post(caminho(), pedido({campo: "assunto"}));
    expect(res.status).toBe(400);
    expect(ia.chamadas).toHaveLength(0);
  });

  // ── LGPD trail ──────────────────────────────────────────────────────────────

  it("records in the trail that the content left, without copying the content to the log", async () => {
    ia.limpar();
    await prisma.auditLog.deleteMany({where: {entityId: chamadoId}});

    const marco = new Date();
    const res = await cliente("aviao").post(caminho(), pedido());
    expect(res.status).toBe(200);

    // recordAudit is asynchronous on purpose: the write does not hold the response.
    const registro = await esperarAte(() =>
      prisma.auditLog.findFirst({
        // Anchored on the actor and the instant: recordAudit is fired without
        // awaiting, so the previous test's write may arrive after the deleteMany.
        where: {entityId: chamadoId, action: "export", actorId: usuarioId, createdAt: {gte: marco}},
        orderBy: {createdAt: "desc"},
      }),
    );
    expect(registro).not.toBeNull();
    expect(registro!.entity).toBe("issue");
    expect(registro!.actorId).toBe(usuarioId);

    const meta = registro!.metadata as Record<string, unknown>;
    expect(meta.servico).toBe("ia-requisitos");
    expect(meta.formato).toBe("aviao");
    expect(meta.destino).toBe(new URL(ia.base).host);
    expect(meta.campo).toBe("comentario");
    expect(meta.projeto_id).toBe(projetoId);
    expect(meta.chamado_id).toBe(chamadoId);
    expect(meta.caracteres_enviados).toBe(37);
    expect(meta.comentarios_enviados).toBe(1);
    expect(meta.anexos_enviados).toBe(1);
    expect(meta.anexos_com_texto).toBe(1);

    // The trail says it left; it is not a second copy of what left.
    const gravado = JSON.stringify({changes: registro!.changes, metadata: registro!.metadata});
    expect(gravado).not.toContain("O total do rodapé está errado");
    expect(gravado).not.toContain(TEXTO_DO_PRINT);
    expect(gravado).not.toContain("Acontece desde a atualização");
    // Nor the AI credential, which never leaves the server.
    expect(gravado).not.toContain("chave-secreta-do-servidor");
  });

  it("with the AI off there is nothing to record: nothing left the application", async () => {
    await prisma.auditLog.deleteMany({where: {entityId: chamadoId}});
    const marco = new Date();
    const res = await cliente("desligada").post(caminho(), pedido());
    expect(res.status).toBe(200);

    await Bun.sleep(300);
    expect(
      await prisma.auditLog.count({where: {entityId: chamadoId, action: "export", createdAt: {gte: marco}}}),
    ).toBe(0);
  });
});
