/**
 * Permission architecture: no route decides access by the role NUMBER.
 *
 * Every question "can this person do X?" goes through the action matrix
 * (`requireProjectAction`, `requireWorkspaceAction`, `hasWorkspaceAction`…).
 * Comparing `role` with a number ignores the role configured on the screen, the
 * per-person exceptions, and the fork's roles (Atendimento 6, Qualidade 8, TI 12), and that
 * is how Manager was left unable to manage members and IT without cycles.
 *
 * A legitimate structural rule (a workspace admin participates in every system,
 * statistics counting) carries the `permissao-estrutural` marker on the line or
 * on the line above, with the reason. It reads the files; it does not run anything.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";

const SRC = path.resolve(import.meta.dir, "../../src");

const PADROES_PROIBIDOS = [
  /\brole\s*(<|>|<=|>=)\s*\d+/,
  /\brole\s*===?\s*\d+/,
  /\brole:\s*\{\s*(gte|gt|lt|lte|in)\b/,
  /\brequireWorkspaceWriter\b/,
  /\brequireWorkspaceAdmin\b/,
  /\brequireRoleAdmin\b/,
  /\bNIVEL_ADMIN\b/,
];

const listFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((nome) => {
    const caminho = path.join(dir, nome);
    if (statSync(caminho).isDirectory()) return listFiles(caminho);
    return caminho.endsWith(".ts") ? [caminho] : [];
  });

const findViolations = (): string[] =>
  listFiles(SRC).flatMap((arquivo) => {
    const linhas = readFileSync(arquivo, "utf8").split("\n");
    return linhas.flatMap((linha, i) => {
      if (linha.trim().startsWith("//") || linha.trim().startsWith("*")) return [];
      if (!PADROES_PROIBIDOS.some((p) => p.test(linha))) return [];
      const marcado = `${linhas[i - 1] ?? ""}\n${linha}`.includes("permissao-estrutural");
      return marcado ? [] : [`${path.relative(SRC, arquivo)}:${i + 1}: ${linha.trim()}`];
    });
  });

describe("access check", () => {
  it("does not compare role with a number outside the action matrix", () => {
    expect(findViolations()).toEqual([]);
  });
});
