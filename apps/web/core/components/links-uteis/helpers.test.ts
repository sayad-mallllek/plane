/**
 * Building the Useful links address: the copied link must open outside here,
 * so it is born from the origin the screen is open on, never from a fixed address.
 */
import { describe, expect, it } from "bun:test";
import { buildEndereco, readCaminhoDoCartao, readValorInicial } from "./helpers";
import type { TCartaoDeLink } from "@/services/links-uteis.service";

const cartaoBase = {
  chave: "portal",
  titulo: "Portal do cliente",
  descricao: "Onde o cliente abre a solicitação.",
  quemUsa: "Cliente com conta do portal.",
};

const pronto: TCartaoDeLink = { ...cartaoBase, caminho: "/portal?workspace=quality", campo: null, aviso: null };

const comCampo: TCartaoDeLink = {
  ...cartaoBase,
  chave: "transcricao",
  caminho: "",
  campo: { rotulo: "Protocolo", exemplo: "20260922-0007", prefixo: "/quality/chat-view/", sufixo: "", opcoes: [] },
  aviso: null,
};

const comOpcoes: TCartaoDeLink = {
  ...comCampo,
  campo: {
    rotulo: "Sistema",
    exemplo: "SIART",
    prefixo: "/chat-api/client?workspace=quality&system=",
    sufixo: "",
    opcoes: [
      { valor: "SIART", rotulo: "SIART" },
      { valor: "ALMOXA", rotulo: "Almoxarifado" },
    ],
  },
};

describe("readCaminhoDoCartao", () => {
  it("card without a field already comes with the path ready", () => {
    expect(readCaminhoDoCartao(pronto, "")).toBe("/portal?workspace=quality");
  });

  it("card with a field builds the path with the chosen value", () => {
    expect(readCaminhoDoCartao(comCampo, "20260922-0007")).toBe("/quality/chat-view/20260922-0007");
  });

  it("value with a special character is escaped, otherwise the link breaks", () => {
    expect(readCaminhoDoCartao(comOpcoes, "SIS TEMA&x")).toBe(
      "/chat-api/client?workspace=quality&system=SIS%20TEMA%26x"
    );
  });

  it("without a value there is no path: no half link", () => {
    expect(readCaminhoDoCartao(comCampo, "   ")).toBe("");
  });
});

describe("buildEndereco", () => {
  it("joins the screen origin with the path", () => {
    expect(buildEndereco("https://plane.qualitysistemas.inf.br", "/portal?workspace=quality")).toBe(
      "https://plane.qualitysistemas.inf.br/portal?workspace=quality"
    );
  });

  it("origin with a trailing slash does not become a double slash", () => {
    expect(buildEndereco("http://10.1.2.12/", "/god-mode/")).toBe("http://10.1.2.12/god-mode/");
  });

  it("without a path there is no address to copy", () => {
    expect(buildEndereco("https://exemplo.com", "")).toBe("");
  });
});

describe("readValorInicial", () => {
  it("field with a list already starts on the first option", () => {
    expect(readValorInicial(comOpcoes)).toBe("SIART");
  });

  it("free field starts empty", () => {
    expect(readValorInicial(comCampo)).toBe("");
  });

  it("card without a field has no value", () => {
    expect(readValorInicial(pronto)).toBe("");
  });
});
