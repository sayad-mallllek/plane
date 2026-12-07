/**
 * Message bubble color. The design system turns off the default
 * Tailwind palette (`--color-*: initial` in `@plane/tailwind-config/variables.css`):
 * `bg-indigo-600` generates no CSS and the agent bubble was transparent with
 * white text, unreadable in the light theme. Every bubble color class must
 * exist in the theme. Run with `bun test core/components/chat/atendente/cores-do-atendimento`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  BOLHA_DA_MENSAGEM,
  COR_DE_LIDA,
  CORES_DO_AVATAR,
  COR_DA_ESTRELA,
  COR_DE_LIGACAO_ATENDIDA,
  COR_DO_CONTADOR,
  COR_DO_STATUS,
  FAIXA_DA_FILA,
  ETIQUETA_DO_CABECALHO,
  TOM_DO_BOTAO,
  findClasseDaBolha,
  findCorDoAvatar,
  findCorDoStatus,
  findRotuloDoStatus,
} from "@/components/chat/atendente/cores-do-atendimento";

// The package only exports index.css; the theme lives next to it.
const TEMA = readFileSync(join(dirname(require.resolve("@plane/tailwind-config/index.css")), "variables.css"), "utf8");

const PREFIXO_DE_COR: Record<string, string[]> = {
  bg: ["--background-color-", "--color-"],
  text: ["--text-color-", "--color-"],
  border: ["--border-color-", "--color-"],
};

const WITHOUT_COR = new Set(["border", "border-dashed", "border-solid"]);

const isCorDoTema = (classe: string) => {
  const [utilidade = "", ...resto] = classe.split("-");
  const nome = resto.join("-");
  return (PREFIXO_DE_COR[utilidade] ?? []).some((prefixo) => TEMA.includes(`${prefixo}${nome}:`));
};

const findCoresInexistentes = (classes: string) =>
  classes
    .split(/\s+/)
    .map((classe) => classe.split(":").at(-1) ?? "")
    .filter((classe) => !WITHOUT_COR.has(classe))
    .filter((classe) => /^(bg|text|border)-/.test(classe))
    .filter((classe) => !isCorDoTema(classe));

describe("message bubble", () => {
  it("the theme turns off the default palette: indigo does not exist", () => {
    expect(findCoresInexistentes("bg-indigo-600 text-white")).toEqual(["bg-indigo-600"]);
  });

  it("every color class of the bubbles, the read check and the avatar exists in the theme", () => {
    expect(Object.values(BOLHA_DA_MENSAGEM).flatMap(findCoresInexistentes)).toEqual([]);
    expect(findCoresInexistentes(COR_DE_LIDA)).toEqual([]);
    expect(CORES_DO_AVATAR.flatMap(findCoresInexistentes)).toEqual([]);
  });

  it("the agent bubble has an accent background and text on color", () => {
    expect(findClasseDaBolha("attendant")).toContain("bg-accent-primary");
    expect(findClasseDaBolha("attendant")).toContain("text-on-color");
  });

  it("the customer bubble follows the surface with primary text", () => {
    expect(findClasseDaBolha("client")).toContain("bg-surface-1");
    expect(findClasseDaBolha("client")).toContain("text-primary");
  });
});

describe("header and conversation list", () => {
  it("every color class of status, tag, button, queue strip, star and counter exists in the theme", () => {
    expect(Object.values(COR_DO_STATUS).flatMap(findCoresInexistentes)).toEqual([]);
    expect(Object.values(ETIQUETA_DO_CABECALHO).flatMap(findCoresInexistentes)).toEqual([]);
    expect(Object.values(TOM_DO_BOTAO).flatMap(findCoresInexistentes)).toEqual([]);
    expect(Object.values(FAIXA_DA_FILA).flatMap(findCoresInexistentes)).toEqual([]);
    expect([COR_DA_ESTRELA, COR_DE_LIGACAO_ATENDIDA, COR_DO_CONTADOR].flatMap(findCoresInexistentes)).toEqual([]);
  });

  it("known status has a Portuguese label; unknown comes back as it came", () => {
    expect(findRotuloDoStatus("paused")).toBe("Em pausa");
    expect(findRotuloDoStatus("queued")).toBe("Na fila");
    expect(findRotuloDoStatus("novo")).toBe("novo");
  });

  it("status desconhecido usa a camada neutra", () => {
    expect(findCorDoStatus("novo")).toBe("bg-layer-2 text-secondary");
  });

  it("the avatar always picks the same color for the same name", () => {
    expect(findCorDoAvatar("Maria")).toBe(findCorDoAvatar("Maria"));
    expect(CORES_DO_AVATAR).toContain(findCorDoAvatar("Maria") as (typeof CORES_DO_AVATAR)[number]);
  });
});
