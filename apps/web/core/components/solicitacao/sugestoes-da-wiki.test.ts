/**
 * The "In the wiki" block of the request modal: the text that goes into the
 * search (title + complement without HTML) and when it is worth searching.
 */
import { describe, expect, it } from "bun:test";
import {
  buildTextoDaBuscaNaWiki,
  extractTextoDoHtml,
  isHoraDeBuscarNaWiki,
  MENSAGEM_SEM_IA,
  readFontesDaSugestao,
  readMensagemDaSugestao,
} from "@/components/solicitacao/sugestoes-da-wiki";

describe("extractTextoDoHtml", () => {
  it("strips the tags and joins the blocks with a space", () => {
    expect(extractTextoDoHtml("<p>Guia não</p><p><strong>emite</strong> no SIA</p>")).toBe("Guia não emite no SIA");
  });

  it("replaces the most common entities with the character", () => {
    expect(extractTextoDoHtml("<p>Tributos&nbsp;&amp; Taxas &lt;2026&gt; &quot;ok&quot; &#39;x&#39;</p>")).toBe(
      "Tributos & Taxas <2026> \"ok\" 'x'"
    );
  });

  it("an empty editor becomes empty text", () => {
    expect(extractTextoDoHtml("<p></p>")).toBe("");
    expect(extractTextoDoHtml("")).toBe("");
  });
});

describe("buildTextoDaBuscaNaWiki", () => {
  it("joins the title and the complement without HTML", () => {
    expect(buildTextoDaBuscaNaWiki("  Nota fiscal ", "<p>não sai no</p><p>SIA</p>")).toBe("Nota fiscal não sai no SIA");
  });

  it("only the title, when the complement is empty", () => {
    expect(buildTextoDaBuscaNaWiki("Nota fiscal rejeitada", "<p></p>")).toBe("Nota fiscal rejeitada");
  });
});

describe("isHoraDeBuscarNaWiki", () => {
  it("searches from three words on", () => {
    expect(isHoraDeBuscarNaWiki("nota fiscal rejeitada")).toBe(true);
  });

  it("with fewer than three words it does not search", () => {
    expect(isHoraDeBuscarNaWiki("nota fiscal")).toBe(false);
    expect(isHoraDeBuscarNaWiki("")).toBe(false);
  });

  it("punctuation and space do not count as words", () => {
    expect(isHoraDeBuscarNaWiki("nota  , - fiscal ...")).toBe(false);
  });
});

const FONTE = { name: "Emissão de guia", url: "https://wiki.qualitysistemas.inf.br/siart/guia" };

describe("readMensagemDaSugestao", () => {
  it("returns the suggestion when there was one", () => {
    expect(readMensagemDaSugestao({ sugestao: "Reemita a guia.", paginas_consultadas: [] })).toBe("Reemita a guia.");
  });

  it("returns the reason when there was none", () => {
    expect(readMensagemDaSugestao({ sugestao: null, motivo: MENSAGEM_SEM_IA })).toBe(MENSAGEM_SEM_IA);
  });

  it("with no response, warns that the Quality AI did not answer", () => {
    expect(readMensagemDaSugestao(undefined)).toBe(MENSAGEM_SEM_IA);
    expect(MENSAGEM_SEM_IA).not.toContain("—");
  });
});

describe("readFontesDaSugestao", () => {
  it("returns the pages the AI consulted", () => {
    expect(readFontesDaSugestao({ sugestao: "Reemita a guia.", paginas_consultadas: [FONTE] })).toEqual([FONTE]);
  });

  it("with no suggestion, there is no source", () => {
    expect(readFontesDaSugestao({ sugestao: null, motivo: MENSAGEM_SEM_IA })).toEqual([]);
    expect(readFontesDaSugestao(undefined)).toEqual([]);
  });
});
