/**
 * The chat does not decide access by role number: it asks the matrix for the action
 * (`hasChatAction` / `listAtendentes` in src/permissoes.ts). Reads the files.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";

const SRC = path.resolve(import.meta.dir, "../src");
const PROIBIDOS = [/\brole\s*(<|>|<=|>=)\s*\$?\{?\s*\w*\s*\d*/, /\bPAPEL\./];

const listFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((nome) => {
    const caminho = path.join(dir, nome);
    if (statSync(caminho).isDirectory()) return listFiles(caminho);
    return caminho.endsWith(".ts") ? [caminho] : [];
  });

describe("chat permissions", () => {
  it("no numeric role comparison outside the matrix", () => {
    const violacoes = listFiles(SRC).flatMap((arquivo) =>
      readFileSync(arquivo, "utf8")
        .split("\n")
        .flatMap((linha, i) =>
          PROIBIDOS.some((p) => p.test(linha)) ? [`${path.relative(SRC, arquivo)}:${i + 1}: ${linha.trim()}`] : []
        )
    );
    expect(violacoes).toEqual([]);
  });
});
