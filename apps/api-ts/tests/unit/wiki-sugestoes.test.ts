/**
 * Quality wiki suggestions when opening a request: how the free-text problem
 * becomes a query for the Quality AI, how each result becomes a suggestion
 * (wiki address, system, excerpt), the priority of the chosen system's pages,
 * the question for the AI and the cutting of the response.
 * Pure, no database and no network.
 */
import { describe, expect, it } from "bun:test";
import { readConfigDaIaDaQuality } from "@modules/wiki-sugestoes/clientes/ia-da-quality";
import {
  buildConsultaDaWiki,
  buildPerguntaDeResolucao,
  buildTrechoDoConteudo,
  buildReadUrlDaPagina,
  buildUrlDaWiki,
  buildUrlDoInforme,
  isPaginaDoSistema,
  LIMITE_DA_SUGESTAO,
  LIMITE_DE_TERMOS_DA_WIKI,
  LIMITE_DO_TRECHO,
  limitSugestao,
  mapSugestaoDaWiki,
  prioritizePaginasDoSistema,
  readIdsPorCaminho,
  readPaginasDaBusca,
  readPedidoDeResolucao,
  readRespostaDaIa,
  readSistemaDoPath,
  type PaginaDaIaDaQuality,
} from "@modules/wiki-sugestoes/wiki-sugestoes.rules";

const WIKI = "https://wiki.qualitysistemas.inf.br";
const INFORME = "https://informe.qualitysistemas.inf.br";

const pagina = (extra: Partial<PaginaDaIaDaQuality> = {}): PaginaDaIaDaQuality => ({
  id: "1",
  title: "Página",
  path: "web/Pagina",
  tags: [],
  summary: "",
  ...extra,
});

describe("buildConsultaDaWiki", () => {
  it("removes empty words and joins the terms with OR", () => {
    expect(buildConsultaDaWiki("O cliente não consegue emitir a nota fiscal")).toBe("emitir or nota or fiscal");
  });

  it("keeps the accent: the Quality wiki search distinguishes emissão from emissao", () => {
    expect(buildConsultaDaWiki("Emissão da Guia de recolhimento")).toBe("emissão or guia or recolhimento");
  });

  it("empty text, whitespace only or only empty words does not become a query", () => {
    expect(buildConsultaDaWiki("")).toBe("");
    expect(buildConsultaDaWiki("   ")).toBe("");
    expect(buildConsultaDaWiki("o de a que para com não está")).toBe("");
  });

  it("does not repeat a term, ignoring case and accents, and keeps the first spelling", () => {
    expect(buildConsultaDaWiki("Nota nota NOTA guia Guía")).toBe("nota or guia");
  });

  it("punctuation and typed operators do not enter the query", () => {
    expect(buildConsultaDaWiki('"boleto" -vencido OR (remessa) and; <p>banco</p>')).toBe(
      "boleto or vencido or remessa or banco"
    );
  });

  it("keeps numbers with three digits or more, such as an error code", () => {
    expect(buildConsultaDaWiki("erro 500 ao gerar a guia 12")).toBe("erro or 500 or gerar or guia");
  });

  it("limits the number of terms, in the order they were written", () => {
    const texto = "alfa bravo charlie delta echo foxtrot golf hotel india juliett kilo";
    const termos = buildConsultaDaWiki(texto).split(" or ");
    expect(termos).toHaveLength(LIMITE_DE_TERMOS_DA_WIKI);
    expect(termos[0]).toBe("alfa");
  });
});

describe("readPaginasDaBusca", () => {
  it("reads the /api/wiki/search results, with id as text", () => {
    const corpo = {
      success: true,
      results: [
        { id: 348, title: "Parâmetros do Simples", path: "siart/Config", tags: ["siart"], summary: "Resumo" },
        { id: "12", title: "Sem tags", path: "web/x" },
      ],
      total: 2,
    };
    expect(readPaginasDaBusca(corpo)).toEqual([
      { id: "348", title: "Parâmetros do Simples", path: "siart/Config", tags: ["siart"], summary: "Resumo" },
      { id: "12", title: "Sem tags", path: "web/x", tags: [], summary: "" },
    ]);
  });

  it("a malformed response becomes an empty list", () => {
    expect(readPaginasDaBusca(null)).toEqual([]);
    expect(readPaginasDaBusca({ success: false, error: "x" })).toEqual([]);
    expect(readPaginasDaBusca({ results: "x" })).toEqual([]);
  });

  it("discards a result without id, title or path", () => {
    expect(readPaginasDaBusca({ results: [{ id: 1, title: "", path: "a" }, { title: "b", path: "b" }, 3] })).toEqual(
      []
    );
  });
});

describe("buildUrlDaWiki", () => {
  it("is the wiki's public address followed by the path", () => {
    expect(buildUrlDaWiki(WIKI, "siart/ConfigParametros")).toBe(`${WIKI}/siart/ConfigParametros`);
  });

  it("encodes each path segment, keeping the slashes", () => {
    expect(buildUrlDaWiki(WIKI, "Planejar/Orçamento modalidade")).toBe(`${WIKI}/Planejar/Or%C3%A7amento%20modalidade`);
  });
});

describe("buildUrlDoInforme", () => {
  it("opens the document by id in the informe, not by the path in the wiki", () => {
    expect(buildUrlDoInforme(INFORME, "349")).toBe(`${INFORME}/document/349`);
  });
});

describe("readIdsPorCaminho", () => {
  it("reads the id of each path from the document list, without leading or trailing slashes", () => {
    const corpo = { documents: [{ id: 349, path: "/web/Sancoes/" }, { id: "12", path: "siart/guia" }, { path: "x" }] };
    expect(readIdsPorCaminho(corpo)).toEqual(
      new Map([
        ["web/Sancoes", "349"],
        ["siart/guia", "12"],
      ])
    );
  });

  it("a malformed body becomes an empty map", () => {
    expect(readIdsPorCaminho(null).size).toBe(0);
    expect(readIdsPorCaminho({ documents: "x" }).size).toBe(0);
  });
});

describe("buildReadUrlDaPagina", () => {
  const readUrl = buildReadUrlDaPagina({ urlDoInforme: INFORME, urlDaWiki: WIKI }, new Map([["siart/guia", "12"]]));

  it("a path with a known id opens in the informe", () => {
    expect(readUrl("/siart/guia")).toBe(`${INFORME}/document/12`);
  });

  it("a path without a known id opens in the wiki, so the link does not break", () => {
    expect(readUrl("web/boleto")).toBe(`${WIKI}/web/boleto`);
  });
});

describe("readSistemaDoPath", () => {
  it("is the first path segment", () => {
    expect(readSistemaDoPath("siart/ConfigParametros")).toBe("siart");
    expect(readSistemaDoPath("Planejar")).toBe("Planejar");
    expect(readSistemaDoPath("/web/SIART")).toBe("web");
  });
});

describe("isPaginaDoSistema", () => {
  const siart = { identifier: "SIART", name: "Sistema de Arrecadação" };

  it("a path segment is the identifier, ignoring case", () => {
    expect(isPaginaDoSistema("siart/ConfigParametrosIrregularidadeSimplesNacional", [], siart)).toBe(true);
    expect(isPaginaDoSistema("web/SIART/Emissao_de_guias", [], siart)).toBe(true);
  });

  it("a path segment is the name, ignoring accents and underscores", () => {
    expect(isPaginaDoSistema("Sistema_de_Arrecadacao/x", [], siart)).toBe(true);
    expect(isPaginaDoSistema("web/sistema_de_arrecadação/x", [], siart)).toBe(true);
  });

  it("one of the tags is the identifier or the name", () => {
    expect(isPaginaDoSistema("web/x", ["nota", "Siart"], siart)).toBe(true);
    expect(isPaginaDoSistema("web/x", ["sistema de arrecadação"], siart)).toBe(true);
  });

  it("the system inside a word does not count", () => {
    expect(isPaginaDoSistema("web/SIARTweb/x", ["siartweb"], siart)).toBe(false);
    expect(isPaginaDoSistema("Planejar/Emissao_de_guias_siart", [], siart)).toBe(false);
  });

  it("a system with neither identifier nor name matches nothing", () => {
    expect(isPaginaDoSistema("x/y", [""], { identifier: "", name: "" })).toBe(false);
  });
});

describe("prioritizePaginasDoSistema", () => {
  const paginas = [
    pagina({ id: "1", path: "web/a" }),
    pagina({ id: "2", path: "siart/b" }),
    pagina({ id: "3", path: "Planejar/c" }),
    pagina({ id: "4", path: "web/d", tags: ["siart"] }),
  ];

  it("the system's pages come first, each group in search order", () => {
    const ordem = prioritizePaginasDoSistema(paginas, { identifier: "SIART", name: "SIART" }).map((p) => p.id);
    expect(ordem).toEqual(["2", "4", "1", "3"]);
  });

  it("without a chosen system, the search order stays", () => {
    expect(prioritizePaginasDoSistema(paginas, null).map((p) => p.id)).toEqual(["1", "2", "3", "4"]);
  });
});

describe("buildTrechoDoConteudo", () => {
  it("removes the repeated title, the markup and the entities", () => {
    const html = "<h1>Número da nota</h1>\n<p>Ajustado o <strong>número</strong>&nbsp;da DPS &amp; da nota.</p>";
    expect(buildTrechoDoConteudo(html)).toBe("Ajustado o número da DPS & da nota.");
  });

  it("long content is cut at the end of a word, with an ellipsis", () => {
    const trecho = buildTrechoDoConteudo(`<p>${"palavra ".repeat(100)}</p>`);
    expect(trecho.length).toBeLessThanOrEqual(LIMITE_DO_TRECHO);
    expect(trecho.endsWith("palavra…")).toBe(true);
  });

  it("empty content becomes empty text", () => {
    expect(buildTrechoDoConteudo("")).toBe("");
    expect(buildTrechoDoConteudo("<figure><img src='x.png'></figure>")).toBe("");
  });
});

describe("mapSugestaoDaWiki", () => {
  it("returns id, title, summary excerpt, informe address and the system", () => {
    const resultado = mapSugestaoDaWiki(
      pagina({ id: "348", title: "Simples Nacional", path: "siart/Config", tags: ["siart"], summary: "Resumo" }),
      INFORME
    );
    expect(resultado).toEqual({
      id: "348",
      name: "Simples Nacional",
      trecho: "Resumo",
      url: `${INFORME}/document/348`,
      sistema: "siart",
    });
  });

  it("without a summary, the excerpt comes from the page content", () => {
    expect(mapSugestaoDaWiki(pagina({ tags: ["a"] }), INFORME, "<p>Abra Tributos.</p>").trecho).toBe("Abra Tributos.");
  });

  it("without a summary or content, the excerpt is the tags", () => {
    expect(mapSugestaoDaWiki(pagina({ tags: ["nota", "fiscal"] }), INFORME).trecho).toBe("nota, fiscal");
  });
});

describe("limitSugestao", () => {
  it("short text comes back without leading or trailing spaces", () => {
    expect(limitSugestao("  Reemita a guia pelo menu Tributos.  ")).toBe("Reemita a guia pelo menu Tributos.");
  });

  it("long text is cut at the end of a word, with an ellipsis", () => {
    const cortado = limitSugestao("palavra ".repeat(200));
    expect(cortado.length).toBeLessThanOrEqual(LIMITE_DA_SUGESTAO);
    expect(cortado.endsWith("palavra…")).toBe(true);
  });
});

describe("readPedidoDeResolucao", () => {
  it("reads the text and the page ids, without duplicates, without non-ids and without exceeding the limit", () => {
    const pedido = readPedidoDeResolucao({
      texto: "  Guia não emite  ",
      paginas: ["1", 2, "1", "", "../admin", "abc", "3", "4", "5", "6"],
    });
    expect(pedido).toEqual({ texto: "Guia não emite", paginaIds: ["1", "2", "3", "4", "5"] });
  });

  it("a missing or malformed body becomes an empty request", () => {
    expect(readPedidoDeResolucao(undefined)).toEqual({ texto: "", paginaIds: [] });
    expect(readPedidoDeResolucao({ texto: 10, paginas: "a" })).toEqual({ texto: "", paginaIds: [] });
  });
});

describe("buildPerguntaDeResolucao", () => {
  it("asks what to do to solve the problem, in Portuguese, with the report", () => {
    const pergunta = buildPerguntaDeResolucao("A guia não emite", []);
    expect(pergunta).toContain("A guia não emite");
    expect(pergunta).toContain("resolve");
    expect(pergunta).not.toContain("Wiki pages");
  });

  it("mentions the page titles when they come", () => {
    const pergunta = buildPerguntaDeResolucao("A guia não emite", ["Emissão de guia", "Boleto"]);
    expect(pergunta).toContain("Emissão de guia; Boleto");
  });
});

const resposta = (extra: Record<string, unknown> = {}) => ({
  query: "pergunta",
  response: "Reemita a guia pelo menu Tributos.",
  source_info: {
    source: "Knowledge Base",
    pages_consulted: [
      { id: "siart/guia", title: "Emissão de guia", path: "siart/guia" },
      { id: "siart/guia", title: "Emissão de guia", path: "siart/guia" },
      { id: "web/boleto", title: "Boleto", path: "web/boleto" },
    ],
  },
  ...extra,
});

describe("readRespostaDaIa", () => {
  const URL = buildReadUrlDaPagina({ urlDoInforme: INFORME, urlDaWiki: WIKI }, new Map([["siart/guia", "12"]]));

  it("returns the suggestion and the consulted pages, without duplicates, with each one's address", () => {
    expect(readRespostaDaIa(resposta(), URL)).toEqual({
      sugestao: "Reemita a guia pelo menu Tributos.",
      paginas_consultadas: [
        { name: "Emissão de guia", url: `${INFORME}/document/12` },
        { name: "Boleto", url: `${WIKI}/web/boleto` },
      ],
    });
  });

  it("a long response arrives cut to the notice length", () => {
    const lida = readRespostaDaIa(resposta({ response: "Faça assim. ".repeat(120) }), URL);
    expect(lida?.sugestao.length).toBeLessThanOrEqual(LIMITE_DA_SUGESTAO);
    expect(lida?.sugestao.endsWith("…")).toBe(true);
  });

  it("without consulted pages, the list comes back empty", () => {
    expect(readRespostaDaIa({ response: "Faça assim." }, URL)).toEqual({
      sugestao: "Faça assim.",
      paginas_consultadas: [],
    });
  });

  it("the error the AI returns with status 200 does not become a suggestion", () => {
    const erro = { response: "Desculpe, ocorreu um erro ao processar", source_info: { source: "Error" } };
    expect(readRespostaDaIa(erro, URL)).toBeNull();
  });

  it("an empty or malformed response does not become a suggestion", () => {
    expect(readRespostaDaIa(null, URL)).toBeNull();
    expect(readRespostaDaIa({ response: "   " }, URL)).toBeNull();
    expect(readRespostaDaIa({ error: "Erro na consulta à IA" }, URL)).toBeNull();
  });
});

describe("readConfigDaIaDaQuality", () => {
  it("without an environment variable, points to the Quality AI, wiki and informe in production", () => {
    expect(readConfigDaIaDaQuality({})).toMatchObject({
      urlDaIa: "https://ia.qualitysistemas.inf.br",
      urlDaWiki: "https://wiki.qualitysistemas.inf.br",
      urlDoInforme: "https://informe.qualitysistemas.inf.br",
      tempoLimiteMs: 6000,
    });
  });

  it("reads the addresses from the environment, without the trailing slash", () => {
    const config = readConfigDaIaDaQuality({
      IA_DA_QUALITY_URL: "http://localhost:9999/",
      WIKI_DA_QUALITY_URL: " http://wiki.local// ",
      INFORME_DA_QUALITY_URL: "http://informe.local/",
    });
    expect(config).toMatchObject({
      urlDaIa: "http://localhost:9999",
      urlDaWiki: "http://wiki.local",
      urlDoInforme: "http://informe.local",
    });
  });
});
