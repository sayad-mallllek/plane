/**
 * Phone normalization used to match WhatsApp with the Owner.
 *
 * Here lies the difference between "found the registration" and "the bot asked the
 * name again to someone who has been a client for ten years": WhatsApp delivers
 * 55 DD 9XXXXXXXX and the registration inherited from SAC often stored the same
 * number without the ninth digit.
 */
import { describe, expect, it } from "bun:test";
import { onlyDigitos, telefoneWithDdi, variantesDeTelefone } from "@/responsaveis";

describe("telefoneWithDdi", () => {
  it("prefixes 55 in the Brazilian format without country code", () => {
    expect(telefoneWithDdi("(67) 99999-0000")).toBe("5567999990000");
    expect(telefoneWithDdi("6733210000")).toBe("556733210000");
  });

  it("keeps the number that already came with a country code", () => {
    expect(telefoneWithDdi("5567999990000")).toBe("5567999990000");
  });

  it("returns empty when there is no digit at all", () => {
    expect(telefoneWithDdi("sem telefone")).toBe("");
    expect(onlyDigitos(null)).toBe("");
  });
});

describe("variantesDeTelefone", () => {
  it("looks for the same mobile with and without the ninth digit", () => {
    const variantes = variantesDeTelefone("5567999990000");
    expect(variantes).toContain("5567999990000");
    expect(variantes).toContain("556799990000");
    expect(variantes).toContain("67999990000");
  });

  it("looks for the landline/old number also in the form with the ninth digit", () => {
    const variantes = variantesDeTelefone("556733210000");
    expect(variantes).toContain("556733210000");
    expect(variantes).toContain("5567933210000");
  });

  it("looks for nothing when the number is too short to be a phone", () => {
    expect(variantesDeTelefone("123")).toEqual([]);
    expect(variantesDeTelefone(undefined)).toEqual([]);
  });
});
