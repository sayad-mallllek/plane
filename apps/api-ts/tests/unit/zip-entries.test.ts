/**
 * Normalization of the paths in an extension ZIP. Removing the first segment
 * from every path flattened legitimate subfolders ("assets/logo.svg" → "logo.svg")
 * and made a nested `entry` vanish; unwrapping is only valid when the whole ZIP
 * is inside a single root directory.
 */
import {describe, expect, it} from "bun:test";
import {normalizeZipEntries} from "@utils/zip-entries";

const u8 = (s: string) => new TextEncoder().encode(s);
const entries = (paths: string[]) => Object.fromEntries(paths.map((p) => [p, u8(p)]));

describe("normalizeZipEntries", () => {
  it("preserves subfolders when the files are at the root", () => {
    const out = normalizeZipEntries(entries(["manifest.json", "plugin.js", "assets/logo.svg"]));
    expect(Object.keys(out).sort()).toEqual(["assets/logo.svg", "manifest.json", "plugin.js"]);
  });

  it("unwraps when the whole ZIP is in a single directory", () => {
    const out = normalizeZipEntries(entries(["dist/manifest.json", "dist/plugin.js", "dist/assets/logo.svg"]));
    expect(Object.keys(out).sort()).toEqual(["assets/logo.svg", "manifest.json", "plugin.js"]);
  });

  it("does not unwrap when there is more than one root directory", () => {
    const out = normalizeZipEntries(entries(["a/x.js", "b/y.js"]));
    expect(Object.keys(out).sort()).toEqual(["a/x.js", "b/y.js"]);
  });

  it("does not unwrap when some file is already at the root", () => {
    const out = normalizeZipEntries(entries(["manifest.json", "dist/plugin.js"]));
    expect(Object.keys(out).sort()).toEqual(["dist/plugin.js", "manifest.json"]);
  });

  it("discards directory entries and redundant slashes", () => {
    const out = normalizeZipEntries({
      "pasta/": u8(""),
      "/manifest.json": u8("m"),
      "assets//logo.svg": u8("l"),
    });
    expect(Object.keys(out).sort()).toEqual(["assets/logo.svg", "manifest.json"]);
  });

  it("an empty ZIP returns an empty object", () => {
    expect(normalizeZipEntries({})).toEqual({});
  });
});
