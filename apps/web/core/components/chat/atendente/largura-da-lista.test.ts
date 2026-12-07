/**
 * Width of the conversation list, which the agent drags: stays between the minimum
 * and the maximum and goes back to the default when the stored value is unusable. Pure.
 * Run with `bun test core/components/chat/atendente`.
 */
import { describe, expect, it } from "bun:test";
import { LARGURA_DA_LISTA, clampLargura, readLarguraSalva } from "@/components/chat/atendente/largura-da-lista";

const { min, max, padrao } = LARGURA_DA_LISTA;

describe("clampLargura", () => {
  it("soma o quanto o mouse andou", () => {
    expect(clampLargura(300, 40)).toBe(340);
    expect(clampLargura(300, -20)).toBe(280);
  });

  it("does not go past the minimum or the maximum", () => {
    expect(clampLargura(300, -1000)).toBe(min);
    expect(clampLargura(300, 1000)).toBe(max);
  });
});

describe("readLarguraSalva", () => {
  it("usa a largura guardada", () => {
    expect(readLarguraSalva("360")).toBe(360);
  });

  it("missing or corrupted value goes back to the default; out of range is adjusted", () => {
    expect(readLarguraSalva(null)).toBe(padrao);
    expect(readLarguraSalva("abc")).toBe(padrao);
    expect(readLarguraSalva("10")).toBe(min);
    expect(readLarguraSalva("9999")).toBe(max);
  });
});
