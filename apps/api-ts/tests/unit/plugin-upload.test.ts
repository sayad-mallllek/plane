/**
 * Plugin upload with an already registered slug. `Plugin.slug` is unique across the whole table
 * (including deleted rows), so the upload only knew how to create: a new version of an
 * existing plugin, or a re-upload after deleting, blew up the constraint.
 * Pure rule, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  compareSemver,
  PLUGIN_UPLOAD_ACAO,
  PluginVersionRejectedError,
  resolvePluginUploadAcao,
} from "@utils/plugin-upload";

describe("compareSemver", () => {
  it("compares number by number, not as text", () => {
    expect(compareSemver("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compareSemver("1.9.0", "1.10.0")).toBeLessThan(0);
    expect(compareSemver("2.0.0", "1.99.99")).toBeGreaterThan(0);
    expect(compareSemver("1.2.3", "1.2.3")).toBe(0);
  });
});

describe("resolvePluginUploadAcao", () => {
  it("a new slug is a registration", () => {
    expect(resolvePluginUploadAcao(null, "1.0.0")).toBe(PLUGIN_UPLOAD_ACAO.CREATE);
  });

  it("a higher version of an active plugin is an update", () => {
    expect(resolvePluginUploadAcao({ version: "1.0.0", deletedAt: null }, "1.1.0")).toBe(PLUGIN_UPLOAD_ACAO.UPGRADE);
  });

  it("an equal version is rejected", () => {
    expect(() => resolvePluginUploadAcao({ version: "1.0.0", deletedAt: null }, "1.0.0")).toThrow(
      PluginVersionRejectedError
    );
  });

  it("a lower version is rejected, with the current version in the message", () => {
    expect(() => resolvePluginUploadAcao({ version: "2.0.0", deletedAt: null }, "1.9.9")).toThrow("2.0.0");
  });

  it("the rejection responds 409", () => {
    const erro = new PluginVersionRejectedError("demo", "1.0.0", "1.0.0");
    expect(erro.status).toBe(409);
  });

  it("a deleted plugin accepts a re-upload at any version", () => {
    const excluido = { version: "2.0.0", deletedAt: new Date() };
    expect(resolvePluginUploadAcao(excluido, "1.0.0")).toBe(PLUGIN_UPLOAD_ACAO.REINSTALL);
    expect(resolvePluginUploadAcao(excluido, "2.0.0")).toBe(PLUGIN_UPLOAD_ACAO.REINSTALL);
  });
});
