/**
 * Every chat color class must exist in the theme. The theme turns off the default
 * Tailwind palette: `bg-amber-50`, `bg-primary` and the like generate no CSS and the screen
 * loses background, border or text with no error at all. Run with
 * `bun test core/components/chat/classes-do-tema`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { findClassesForaDoTema } from "@/components/chat/classes-do-tema";

// The package only exports index.css; the theme lives next to it.
const TEMA = readFileSync(join(dirname(require.resolve("@plane/tailwind-config/index.css")), "variables.css"), "utf8");

const PASTA_DO_CHAT = import.meta.dir;

const listArquivosDoChat = () =>
  [...new Bun.Glob("**/*.{ts,tsx}").scanSync(PASTA_DO_CHAT)].filter((arquivo) => !arquivo.endsWith(".test.ts"));

describe("findClassesForaDoTema", () => {
  it("flags the default palette and the shortcuts the theme does not have", () => {
    expect(
      findClassesForaDoTema('"bg-amber-50 text-red-600 dark:bg-indigo-900/20 hover:bg-primary/90 border-primary"', TEMA)
    ).toEqual(["bg-amber-50", "text-red-600", "bg-indigo-900", "bg-primary", "border-primary"]);
  });

  it("accepts the theme tokens, white and black", () => {
    expect(
      findClassesForaDoTema(
        '"bg-accent-primary text-on-color border-accent-strong hover:bg-accent-primary-hover ring-danger-strong text-white bg-black/40"',
        TEMA
      )
    ).toEqual([]);
  });

  it("ignores size, alignment, width and border style", () => {
    expect(
      findClassesForaDoTema(
        '"text-sm text-11 text-left border border-2 border-b border-t-0 border-dashed ring-4 ring-inset bg-transparent fill-current text-[10px]"',
        TEMA
      )
    ).toEqual([]);
  });

  it("accepts border color with a side", () => {
    expect(findClassesForaDoTema('"border-b-subtle border-t-danger-strong"', TEMA)).toEqual([]);
  });

  it("ignores comments", () => {
    expect(findClassesForaDoTema("// antes era bg-indigo-600\n/* e text-green-600 */", TEMA)).toEqual([]);
  });
});

describe("chat code", () => {
  it("no file in components/chat uses a color class the theme does not generate", () => {
    const foraDoTema = listArquivosDoChat()
      .map((arquivo) => ({
        arquivo,
        classes: findClassesForaDoTema(readFileSync(join(PASTA_DO_CHAT, arquivo), "utf8"), TEMA),
      }))
      .filter(({ classes }) => classes.length > 0);
    expect(foraDoTema).toEqual([]);
  });
});
