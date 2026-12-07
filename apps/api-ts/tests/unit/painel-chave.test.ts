/**
 * TV panel API key: generation, hash, scope, header reading and
 * form validation. All pure — no database.
 */
import { describe, expect, it } from "bun:test";
import {
  ESCOPO_TODOS,
  PAINEIS_DA_CHAVE,
  PREFIXO_DA_CHAVE,
  generateChave,
  hashChave,
  isEscopoLiberado,
  isPainelDaChave,
  parseChaveInput,
  readChaveDaRequisicao,
  readUltimos4,
} from "@modules/painel-tv/chaves/chave";

describe("panel key", () => {
  it("generates with a prefix, enough length and different values on each call", () => {
    const primeira = generateChave();
    const segunda = generateChave();
    expect(primeira.startsWith(PREFIXO_DA_CHAVE)).toBe(true);
    expect(primeira.length).toBeGreaterThanOrEqual(40);
    expect(primeira).not.toBe(segunda);
    expect(primeira).toMatch(/^ptv_[A-Za-z0-9_-]+$/);
  });

  it("the hash is SHA-256 in hexadecimal, stable and different for different keys", () => {
    const chave = generateChave();
    expect(hashChave(chave)).toHaveLength(64);
    expect(hashChave(chave)).toBe(hashChave(chave));
    expect(hashChave(chave)).not.toBe(hashChave(generateChave()));
  });

  it("surrounding whitespace does not change the hash (the TV pastes the key from the URL)", () => {
    const chave = generateChave();
    expect(hashChave(` ${chave}\n`)).toBe(hashChave(chave));
  });

  it("stores only the last four characters so the screen can recognize the key", () => {
    expect(readUltimos4("ptv_abcdefgh1234")).toBe("1234");
  });

  it("knows the five panels", () => {
    expect([...PAINEIS_DA_CHAVE]).toEqual(["ti", "qualidade", "atendimento", "mapa", "backups"]);
    expect(isPainelDaChave("mapa")).toBe(true);
    expect(isPainelDaChave("financeiro")).toBe(false);
  });

  it("the scope unlocks only the panels stored in the key", () => {
    expect(isEscopoLiberado(["ti", "mapa"], "ti")).toBe(true);
    expect(isEscopoLiberado(["ti", "mapa"], "qualidade")).toBe(false);
    expect(isEscopoLiberado([], "ti")).toBe(false);
  });

  it("the general key opens all panels", () => {
    for (const painel of PAINEIS_DA_CHAVE) expect(isEscopoLiberado([ESCOPO_TODOS], painel)).toBe(true);
  });

  it("choosing 'all panels' discards the restricted scopes", () => {
    expect(parseChaveInput({ name: "Recepção", scopes: ["todos", "mapa"] }).data.scopes).toEqual(["todos"]);
  });

  it("reads the key from the header and, failing that, from the URL", () => {
    expect(readChaveDaRequisicao({ "x-panel-key": "ptv_a" }, {})).toBe("ptv_a");
    expect(readChaveDaRequisicao({}, { key: "ptv_b" })).toBe("ptv_b");
    expect(readChaveDaRequisicao({ "x-panel-key": "ptv_a" }, { key: "ptv_b" })).toBe("ptv_a");
    expect(readChaveDaRequisicao({}, {})).toBeNull();
  });

  it("rejects an empty name and an unknown panel, with the message on the field", () => {
    const { erros } = parseChaveInput({ name: "  ", scopes: ["ti", "financeiro"] });
    expect(erros).toEqual([
      { path: "name", message: "Enter the key name." },
      { path: "scopes", message: "Unknown panel: financeiro." },
    ]);
  });

  it("requires at least one panel", () => {
    expect(parseChaveInput({ name: "Recepção", scopes: [] }).erros).toEqual([
      { path: "scopes", message: "Choose at least one panel." },
    ]);
  });

  it("accepts a valid form, without repeating a panel and with the trimmed name", () => {
    const { data, erros } = parseChaveInput({ name: "  TV da recepção ", scopes: ["mapa", "ti", "mapa"] });
    expect(erros).toEqual([]);
    expect(data).toEqual({ name: "TV da recepção", scopes: ["mapa", "ti"] });
  });
});
