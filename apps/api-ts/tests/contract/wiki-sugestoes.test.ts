/**
 * Quality wiki suggestions when opening a request through the service desk.
 *
 * `GET  /workspaces/:slug/wiki/sugestoes/?q=&project_id=`  Quality wiki pages similar to the problem
 * `POST /workspaces/:slug/wiki/sugestoes/resolver/`        what to do, answered by the Quality AI
 *
 * The source is the "IA da Quality" service (`IA_DA_QUALITY_URL`), not the Plane
 * pages. Here it is a FAKE server (`Bun.serve` on a free port) that imitates
 * `/api/wiki/search`, `/api/wiki/document/:id`, `/api/ai/query` and
 * `/api/health`, and each configuration starts its own API instance.
 *
 * What this file locks:
 *  - the search goes out with the terms joined by OR and comes back mapped (address in the
 *    Quality wiki, system, excerpt), at most 5, the chosen system's first;
 *  - service down, erroring or slow returns `[]` and `sugestao: null`, never 500;
 *  - the question to the AI carries the report and the page titles;
 *  - whoever does not open a request (`intake.create`) receives 403;
 *  - the sending of the problem text to the AI goes into the LGPD trail; the search does not.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import { findPortaLivre, startApiDeTeste, type ApiDeTeste } from "@tests/helpers/api-de-teste";
import { apiClient, createMemberWithToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";

type Sugestao = { id: string; name: string; trecho: string; url: string; sistema: string };

const WIKI = "http://wiki.quality.teste";
const INFORME = "http://informe.quality.teste";
const RESPOSTA_DA_IA = "Reemita a nota pelo menu Tributos, opção Notas emitidas, e confira o certificado digital.";

// ── Fake Quality AI ──────────────────────────────────────────────────────────

const RESULTADOS = [
  { id: 101, title: "Informativo NFS-e", path: "web/Nota_Fiscal/informativo", tags: ["nota", "fiscal"], summary: "" },
  {
    id: 102,
    title: "Número da nota fiscal",
    path: "web/Nota_Fiscal/numero",
    tags: ["nfse"],
    summary: "Resumo pronto.",
  },
  { id: 103, title: "Nota no Planejar", path: "Planejar/Nota", tags: [], summary: "" },
  { id: 104, title: "Parâmetros do Simples", path: "siart/ConfigParametros", tags: ["siart"], summary: "" },
  { id: 105, title: "Remessa BB", path: "contabilidade/Remessa_BB", tags: ["remessa", "banco"], summary: "" },
  { id: 106, title: "Guia no SIART", path: "web/Guia", tags: ["Siart"], summary: "" },
  { id: 107, title: "Outro assunto", path: "web/outro", tags: [], summary: "" },
];

const CONTEUDO: Record<string, string> = {
  "101":
    "<h1>Informativo NFS-e</h1><p>Para emitir a nota, abra <strong>Tributos</strong> e escolha Notas emitidas.</p>",
  "104": "<h1>Parâmetros</h1><p>Configure o arquivo de parâmetros do Simples.</p>",
};

type ModoIa = "ok" | "erro" | "lenta" | "erro-com-200";

function startIaDaQualityFalsa() {
  const buscas: string[] = [];
  const perguntas: string[] = [];
  let modo: ModoIa = "ok";

  const findDocumento = (id: string) =>
    RESULTADOS.find((r) => String(r.id) === id)
      ? Response.json({
          success: true,
          document: {
            id: Number(id),
            title: RESULTADOS.find((r) => String(r.id) === id)!.title,
            content: CONTEUDO[id] ?? "",
            description: "",
          },
        })
      : Response.json({ success: false, error: "Documento não encontrado" }, { status: 404 });

  const answer = (question: string) =>
    modo === "erro-com-200"
      ? Response.json({ query: question, response: "Desculpe, ocorreu um erro", source_info: { source: "Error" } })
      : Response.json({
          query: question,
          response: RESPOSTA_DA_IA,
          source_info: {
            source: "Knowledge Base",
            decision_reason: "Conteúdo relevante encontrado (2 trechos da wiki)",
            keywords_searched: ["nota fiscal"],
            pages_consulted: [
              { id: "web/Nota_Fiscal/informativo", title: "Informativo NFS-e", path: "web/Nota_Fiscal/informativo" },
              { id: "web/Nota_Fiscal/informativo", title: "Informativo NFS-e", path: "web/Nota_Fiscal/informativo" },
              { id: "web/sem-id", title: "Página fora da lista", path: "web/sem-id" },
            ],
          },
        });

  const servidor = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/api/health") return Response.json({ status: "healthy" });
      if (modo === "erro") return Response.json({ error: "caiu" }, { status: 500 });
      if (modo === "lenta") await Bun.sleep(1500);
      if (url.pathname === "/api/wiki/search") {
        buscas.push(url.searchParams.get("q") ?? "");
        return Response.json({ success: true, results: RESULTADOS, total: RESULTADOS.length, query: "" });
      }
      if (url.pathname === "/api/wiki/documents") {
        return Response.json({ success: true, documents: RESULTADOS, total: RESULTADOS.length });
      }
      const documento = url.pathname.match(/^\/api\/wiki\/document\/([^/]+)$/);
      if (documento) return findDocumento(documento[1]);
      if (url.pathname === "/api/ai/query" && req.method === "POST") {
        const { question } = (await req.json()) as { question: string };
        perguntas.push(question);
        return answer(question);
      }
      return new Response("caminho desconhecido", { status: 404 });
    },
  });

  return {
    base: `http://localhost:${servidor.port}`,
    buscas,
    perguntas,
    setModo: (novo: ModoIa) => {
      modo = novo;
    },
    clear: () => {
      buscas.length = 0;
      perguntas.length = 0;
      modo = "ok";
    },
    stop: () => servidor.stop(true),
  };
}

const pedido = () => ({ texto: "O cliente não consegue emitir a nota fiscal eletrônica", paginas: ["101", "104"] });

// ── Scenario ──────────────────────────────────────────────────────────────────

describe("Quality wiki suggestions when opening a request", () => {
  const ia = startIaDaQualityFalsa();
  const apis: Record<"ok" | "foraDoAr", ApiDeTeste | undefined> = { ok: undefined, foraDoAr: undefined };
  let slug: string;
  let siartId: string;
  let outroSistemaId: string;
  let atendimentoToken: string;
  let visualizadorToken: string;

  const naApi = (nome: keyof typeof apis, token = atendimentoToken) => apiClient(token, apis[nome]!.base);
  const sugestoes = (q: string, projectId?: string) =>
    `/workspaces/${slug}/wiki/sugestoes/?q=${encodeURIComponent(q)}${projectId ? `&project_id=${projectId}` : ""}`;
  const resolver = () => `/workspaces/${slug}/wiki/sugestoes/resolver/`;

  async function readSugestoes(nome: keyof typeof apis, q: string, projectId?: string): Promise<Sugestao[]> {
    const res = await naApi(nome).get(sugestoes(q, projectId));
    expect(res.status).toBe(200);
    return (await res.json()) as Sugestao[];
  }

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "wiki-sugestoes@plane.test" });
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;
    siartId = (await createProject(ws.id, dono.id, { identifier: "SIART", name: "Arrecadação" })).id;
    outroSistemaId = (await createProject(ws.id, dono.id, { identifier: "PLAN", name: "Planejar" })).id;
    await seedWorkflowRoles(prisma, ws.id);
    // Like most of the Atendimento: role in the workspace, no system.
    atendimentoToken = (await createMemberWithToken(ws.id, 6)).token;
    visualizadorToken = (await createMemberWithToken(ws.id, 5, siartId, 5)).token;

    const portaFechada = await findPortaLivre();
    const tempos = { IA_DA_QUALITY_TIMEOUT_MS: "800", IA_DA_QUALITY_RESPOSTA_TIMEOUT_MS: "800" };
    const [ok, foraDoAr] = await Promise.all([
      startApiDeTeste("wiki-quality-ok", {
        ...tempos,
        IA_DA_QUALITY_URL: ia.base,
        WIKI_DA_QUALITY_URL: `${WIKI}/`,
        INFORME_DA_QUALITY_URL: `${INFORME}/`,
      }),
      startApiDeTeste("wiki-quality-fora", { ...tempos, IA_DA_QUALITY_URL: `http://localhost:${portaFechada}` }),
    ]);
    apis.ok = ok;
    apis.foraDoAr = foraDoAr;
  });

  beforeEach(() => ia.clear());

  afterAll(async () => {
    Object.values(apis).forEach((api) => api?.parar());
    ia.stop();
    await cleanDb();
  });

  // ── search ────────────────────────────────────────────────────────────────

  it("searches the Quality wiki with the report terms joined by OR", async () => {
    await readSugestoes("ok", "O cliente não consegue emitir a nota fiscal eletrônica");
    expect(ia.buscas).toEqual(["emitir or nota or fiscal or eletrônica"]);
  });

  it("returns up to 5 pages with id, title, excerpt, address in the Quality informe and system", async () => {
    const lista = await readSugestoes("ok", "emitir nota fiscal eletrônica");
    expect(lista).toHaveLength(5);
    expect(lista[0]).toEqual({
      id: "101",
      name: "Informativo NFS-e",
      trecho: "Para emitir a nota, abra Tributos e escolha Notas emitidas.",
      url: `${INFORME}/document/101`,
      sistema: "web",
    });
  });

  it("the excerpt is the summary when there is one, and the tags when the page has no text", async () => {
    const lista = await readSugestoes("ok", "emitir nota fiscal eletrônica");
    expect(lista.find((p) => p.id === "102")?.trecho).toBe("Resumo pronto.");
    expect(lista.find((p) => p.id === "105")?.trecho).toBe("remessa, banco");
  });

  it("with the chosen system, its pages come first, by the path or by the tag", async () => {
    const lista = await readSugestoes("ok", "emitir nota fiscal eletrônica", siartId);
    expect(lista.slice(0, 2).map((p) => p.id)).toEqual(["104", "106"]);
    expect(lista.slice(2).map((p) => p.id)).toEqual(["101", "102", "103"]);
  });

  it("the system also matches by name", async () => {
    const lista = await readSugestoes("ok", "emitir nota fiscal eletrônica", outroSistemaId);
    expect(lista[0].id).toBe("103");
  });

  it("a project_id that is not a system of the workspace changes neither the order nor errors", async () => {
    const lista = await readSugestoes("ok", "emitir nota fiscal eletrônica", "nao-e-um-id");
    expect(lista.map((p) => p.id)).toEqual(["101", "102", "103", "104", "105"]);
  });

  it("q empty, absent or only with empty words returns an empty list, without querying the service", async () => {
    expect(await readSugestoes("ok", "")).toEqual([]);
    expect(await readSugestoes("ok", "o de a que para")).toEqual([]);
    const semQ = await naApi("ok").get(`/workspaces/${slug}/wiki/sugestoes/`);
    expect(semQ.status).toBe(200);
    expect(await semQ.json()).toEqual([]);
    expect(ia.buscas).toEqual([]);
  });

  it("a service with an error returns an empty list, never 500", async () => {
    ia.setModo("erro");
    expect(await readSugestoes("ok", "emitir nota fiscal eletrônica")).toEqual([]);
  });

  it("a slow service returns an empty list at the time limit", async () => {
    ia.setModo("lenta");
    expect(await readSugestoes("ok", "emitir nota fiscal eletrônica")).toEqual([]);
  });

  it("a service that is down returns an empty list", async () => {
    expect(await readSugestoes("foraDoAr", "emitir nota fiscal eletrônica")).toEqual([]);
  });

  it("whoever does not open a request does not query", async () => {
    const res = await naApi("ok", visualizadorToken).get(sugestoes("nota fiscal eletrônica"));
    expect(res.status).toBe(403);
    expect(ia.buscas).toEqual([]);
  });

  // ── solution suggestion ───────────────────────────────────────────────────

  it("asks the Quality AI with the report and the page titles and returns the answer", async () => {
    const res = await naApi("ok").post(resolver(), pedido());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      sugestao: RESPOSTA_DA_IA,
      // The AI cites by path: the informe opens by id; what is not in the list opens in the wiki.
      paginas_consultadas: [
        { name: "Informativo NFS-e", url: `${INFORME}/document/101` },
        { name: "Página fora da lista", url: `${WIKI}/web/sem-id` },
      ],
    });
    expect(ia.perguntas).toHaveLength(1);
    expect(ia.perguntas[0]).toContain("não consegue emitir a nota fiscal eletrônica");
    expect(ia.perguntas[0]).toContain("Informativo NFS-e; Parâmetros do Simples");
  });

  it("without pages, asks only with the report", async () => {
    const res = await naApi("ok").post(resolver(), { texto: "A guia não emite", paginas: [] });
    expect(((await res.json()) as any).sugestao).toBe(RESPOSTA_DA_IA);
    expect(ia.perguntas[0]).toContain("A guia não emite");
  });

  it("without text it does not ask", async () => {
    const res = await naApi("ok").post(resolver(), { texto: "   ", paginas: ["101"] });
    const corpo = (await res.json()) as any;
    expect(corpo.sugestao).toBeNull();
    expect(corpo.motivo).toBeTruthy();
    expect(ia.perguntas).toEqual([]);
  });

  it.each(["erro", "erro-com-200", "lenta"] as const)(
    "AI in %s mode: null suggestion with the reason, never 500",
    async (modo) => {
      ia.setModo(modo);
      const res = await naApi("ok").post(resolver(), pedido());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ sugestao: null, motivo: "The Quality AI did not respond right now." });
    }
  );

  it("AI down: null suggestion with the reason", async () => {
    const res = await naApi("foraDoAr").post(resolver(), pedido());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sugestao: null, motivo: "The Quality AI did not respond right now." });
  });

  it("whoever does not open a request does not ask for a suggestion", async () => {
    const res = await naApi("ok", visualizadorToken).post(resolver(), pedido());
    expect(res.status).toBe(403);
    expect(ia.perguntas).toEqual([]);
  });

  it("the sending of the text to the Quality AI goes into the audit trail, without the content", async () => {
    await naApi("ok").post(resolver(), pedido());
    const registro = await prisma.auditLog.findFirst({
      where: {
        entity: "page",
        action: "export",
        AND: [
          { metadata: { path: ["servico"], equals: "wiki-sugestoes" } },
          { metadata: { path: ["operacao"], equals: "resolucao" } },
        ],
      },
      orderBy: { createdAt: "desc" },
    });
    expect(registro).not.toBeNull();
    expect(JSON.stringify(registro!.metadata)).not.toContain("emitir");
    expect(registro!.metadata).toMatchObject({
      caracteres_enviados: pedido().texto.length,
      paginas_enviadas: ["101", "104"],
    });
  });

  it("the search does not record audit: it is only the terms, and each pause in typing is a search", async () => {
    const antes = await prisma.auditLog.count({ where: { metadata: { path: ["servico"], equals: "wiki-sugestoes" } } });
    await readSugestoes("ok", "emitir nota fiscal eletrônica");
    expect(ia.buscas).toHaveLength(1);
    const depois = await prisma.auditLog.count({
      where: { metadata: { path: ["servico"], equals: "wiki-sugestoes" } },
    });
    expect(depois).toBe(antes);
  });
});
