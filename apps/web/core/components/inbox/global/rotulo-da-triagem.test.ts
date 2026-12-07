/**
 * Name of the menu item (and page) for the workspace requests: "Triage" for
 * whoever triages, "Request" for whoever only opens requests. By the actions matrix.
 * Run with `bun test core/components/inbox/global`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";
import { readRotuloDaTriagem } from "./rotulo-da-triagem";

// The text the person reads comes from the i18n package pt-BR locale (the package only exports the build).
const navegacao: unknown = JSON.parse(
  readFileSync(new URL("../../../../../../packages/i18n/src/locales/pt-BR/navigation.json", import.meta.url), "utf-8")
);

const withAcoes =
  (...acoes: string[]) =>
  (acao: string) =>
    acoes.includes(acao);

const readTextoEmPortugues = (chave: string) =>
  chave.split(".").reduce<unknown>((no, parte) => (no as Record<string, unknown>)[parte], navegacao);

describe("readRotuloDaTriagem", () => {
  it("whoever only opens requests sees Request", () => {
    expect(readTextoEmPortugues(readRotuloDaTriagem(withAcoes("intake.create")))).toBe("Solicitação");
  });

  it("whoever triages sees Triage", () => {
    expect(readTextoEmPortugues(readRotuloDaTriagem(withAcoes("intake.review")))).toBe("Triagem");
  });

  it("whoever opens and triages sees Triage", () => {
    expect(readTextoEmPortugues(readRotuloDaTriagem(withAcoes("intake.create", "intake.review")))).toBe("Triagem");
  });

  it("whoever opens tickets and requests, without triaging, sees Request", () => {
    expect(readTextoEmPortugues(readRotuloDaTriagem(withAcoes("intake.create", "issue.create")))).toBe("Solicitação");
  });
});
