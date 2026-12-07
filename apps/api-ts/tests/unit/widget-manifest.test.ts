import { describe, it, expect } from "bun:test";
import { validateManifest } from "../../src/utils/widget-manifest";

const VALID = {
  name: "My Widget",
  version: "2.3.1",
  author: "Dev Team",
  entry: "widget.js",
  permissions: ["worker-items.read", "stats.read"],
  description: "A test widget",
};

describe("validateManifest", () => {
  it("returns a validated manifest for valid input", () => {
    const result = validateManifest(VALID);
    expect(result.name).toBe("My Widget");
    expect(result.version).toBe("2.3.1");
    expect(result.permissions).toEqual(["worker-items.read", "stats.read"]);
  });

  it("throws 400 when name is missing", () => {
    const { name, ...rest } = VALID;
    expect(() => validateManifest(rest as any)).toThrow('"name"');
  });

  it("throws 400 when version is missing", () => {
    const { version, ...rest } = VALID;
    expect(() => validateManifest(rest as any)).toThrow('"version"');
  });

  it("throws 400 when version does not follow semver", () => {
    expect(() => validateManifest({ ...VALID, version: "v1.0" })).toThrow("semver");
    expect(() => validateManifest({ ...VALID, version: "1.0" })).toThrow("semver");
    expect(() => validateManifest({ ...VALID, version: "latest" })).toThrow("semver");
  });

  it("accepts version with three numeric parts", () => {
    const result = validateManifest({ ...VALID, version: "0.0.1" });
    expect(result.version).toBe("0.0.1");
  });

  it("throws 400 for unknown permissions", () => {
    expect(() => validateManifest({ ...VALID, permissions: ["unknown.perm"] })).toThrow("unknown permissions");
  });

  it("accepts empty permissions array", () => {
    const result = validateManifest({ ...VALID, permissions: [] });
    expect(result.permissions).toEqual([]);
  });

  it("truncates name longer than 255 chars", () => {
    const longName = "a".repeat(300);
    const result = validateManifest({ ...VALID, name: longName });
    expect(result.name.length).toBe(255);
  });

  // Grid home: the widget can declare the card title and the size it starts at.
  it("accepts card title and default size in the home grid", () => {
    const result = validateManifest({ ...VALID, title: "  Support queue ", defaultSize: "2/3" });
    expect(result.title).toBe("Support queue");
    expect(result.defaultSize).toBe("2/3");
  });

  it("without title and size, both are left out", () => {
    const result = validateManifest(VALID);
    expect(result.title).toBeUndefined();
    expect(result.defaultSize).toBeUndefined();
  });

  it("rejects a default size other than 1/3, 1/2, 2/3 and 1/1", () => {
    expect(() => validateManifest({ ...VALID, defaultSize: "3/4" })).toThrow("defaultSize");
  });
});
