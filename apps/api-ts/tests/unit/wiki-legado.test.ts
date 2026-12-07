/**
 * Legacy import into the wiki: title of each file on the virtual disk,
 * the HTML of the "Processos" page (one attachment block per file) and the HTML of a
 * FAQ page per category. Pure functions, no database or MySQL.
 */
import { describe, expect, it } from "bun:test";
import {
  buildFaqCategoriaHtml,
  buildProcessosHtml,
  buildRespostaHtml,
  findTituloDoArquivo,
  normalizeNomeDeArquivo,
} from "@utils/wiki-legado";

describe("normalizeNomeDeArquivo", () => {
  it("ignores case, accents, separators and extension", () => {
    expect(normalizeNomeDeArquivo("Diagrama de Atividade - Demandas - Cliente.jpg")).toBe(
      normalizeNomeDeArquivo("arquivos_disco/2020/06/Diagrama_de_Atividade___Demandas___Cliente.jpg")
    );
    expect(normalizeNomeDeArquivo("regras_versionamento.jpg")).toBe(normalizeNomeDeArquivo("Regras_Versionamento.JPG"));
  });
});

describe("findTituloDoArquivo", () => {
  const catalogo = new Map([
    [normalizeNomeDeArquivo("Regras_Versionamento.jpg"), "Regras de Versionamento dos Sitemas"],
  ]);

  it("uses the name registered on the virtual disk when the file is known", () => {
    expect(findTituloDoArquivo(catalogo, "regras_versionamento.jpg")).toBe("Regras de Versionamento dos Sitemas");
  });

  it("without a registration, makes the file name readable", () => {
    expect(findTituloDoArquivo(catalogo, "fluxo_trabalho_mensal.jpg")).toBe("Fluxo trabalho mensal");
  });
});

describe("buildProcessosHtml", () => {
  it("one title and one attachment block per file, in title order", () => {
    const html = buildProcessosHtml([
      { titulo: "Fluxo", assetId: "a2", nome: "fluxo.jpg", tamanho: 10, mimeType: "image/jpeg" },
      { titulo: "Diagrama <Cliente>", assetId: "a1", nome: "d.jpg", tamanho: 20, mimeType: "image/jpeg" },
    ]);
    expect(html.indexOf("Diagrama")).toBeLessThan(html.indexOf("Fluxo"));
    expect(html).toContain("<h3>Diagrama &lt;Cliente&gt;</h3>");
    expect(html).toContain(
      '<attachment-component src="a1" name="d.jpg" size="20" mimetype="image/jpeg"></attachment-component>'
    );
    expect(html.match(/<attachment-component/g)).toHaveLength(2);
  });
});

describe("buildRespostaHtml", () => {
  it("plain text becomes paragraphs, escaped", () => {
    expect(buildRespostaHtml("Linha 1\nLinha <2>\n\nOutro")).toBe("<p>Linha 1<br>Linha &lt;2&gt;</p><p>Outro</p>");
  });

  it("legacy HTML is kept, without script or style", () => {
    expect(buildRespostaHtml('<b>ok</b><script>alert(1)</script><style>p{}</style><p onclick="x()">a</p>')).toBe(
      "<b>ok</b><p>a</p>"
    );
  });
});

describe("buildFaqCategoriaHtml", () => {
  it("a subcategory becomes a section; question, answer, system and keywords are included", () => {
    const html = buildFaqCategoriaHtml([
      {
        nome: "Folha",
        perguntas: [{ pergunta: "Como gerar?", resposta: "Assim.", sistema: "SIGAQ", tags: "folha, 13º" }],
      },
    ]);
    expect(html).toContain("<h2>Folha</h2>");
    expect(html).toContain("<h3>Como gerar?</h3>");
    expect(html).toContain("<p>Assim.</p>");
    expect(html).toContain("<p>System: SIGAQ</p>");
    expect(html).toContain("<p>Keywords: folha, 13º</p>");
  });
});
