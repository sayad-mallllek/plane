/**
 * Trail field → screen sentence. Pure.
 * Run with `bun test core/components/core`.
 */
import { describe, expect, it } from "bun:test";
import { hasFraseDoCampo, readActivityField } from "@/components/core/activity-fields";

const CAMPOS_NARRADOS = new Set(["issue", "state", "estimate_point", "target_date"]);

describe("readActivityField", () => {
  it("without a field, the line is the ticket creation", () => {
    expect(readActivityField(null)).toBe("issue");
    expect(readActivityField(undefined)).toBe("issue");
    expect(readActivityField("")).toBe("issue");
  });

  it("the estimate is saved with the type in the name and tells the same story", () => {
    expect(readActivityField("estimate_points")).toBe("estimate_point");
    expect(readActivityField("estimate_categories")).toBe("estimate_point");
  });

  it("the other fields pass through unchanged", () => {
    expect(readActivityField("state")).toBe("state");
  });
});

describe("hasFraseDoCampo", () => {
  it("accepts the field the screen knows how to tell", () => {
    expect(hasFraseDoCampo("state", CAMPOS_NARRADOS)).toBe(true);
    expect(hasFraseDoCampo(null, CAMPOS_NARRADOS)).toBe(true);
    expect(hasFraseDoCampo("estimate_points", CAMPOS_NARRADOS)).toBe(true);
  });

  it("rejects the field without a sentence, which would come out as a line with only the avatar", () => {
    expect(hasFraseDoCampo("portal_resposta", CAMPOS_NARRADOS)).toBe(false);
    expect(hasFraseDoCampo("campo_que_ninguem_conhece", CAMPOS_NARRADOS)).toBe(false);
  });
});
