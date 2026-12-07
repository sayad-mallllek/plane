/**
 * Extension storage drivers (plugins and widgets). Both follow the same
 * contract — put/get/delete/getUrl — and today only the local disk driver exists.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "fs/promises";
import {pluginStorage} from "@utils/plugin-storage";
import {widgetStorage} from "@utils/widget-storage";

// The roots come from the preload (tests/helpers/setup.ts), which runs before any
// import — the storage modules resolve the folder at the top of the file.
const PLUGIN_ROOT = process.env.PLUGIN_STORAGE_ROOT!;
const WIDGET_ROOT = process.env.WIDGET_STORAGE_ROOT!;

const drivers = [
  {label: "pluginStorage", storage: pluginStorage, urlPrefix: "/api/v1/plugins/assets/"},
  {label: "widgetStorage", storage: widgetStorage, urlPrefix: "/api/v1/widgets/assets/"},
] as const;

describe.each(drivers)("$label", ({storage, urlPrefix}) => {
  afterAll(async () => {
    await rm(PLUGIN_ROOT, {recursive: true, force: true});
    await rm(WIDGET_ROOT, {recursive: true, force: true});
  });

  it("writes and reads back, creating the intermediate directories", async () => {
    const key = `slug/1.0.0/bundle.js`;
    await storage.put(key, Buffer.from("export default 1"));
    expect((await storage.get(key)).toString()).toBe("export default 1");
  });

  it("overwrites the same key", async () => {
    const key = `slug/1.0.1/bundle.js`;
    await storage.put(key, Buffer.from("v1"));
    await storage.put(key, Buffer.from("v2"));
    expect((await storage.get(key)).toString()).toBe("v2");
  });

  it("deletes the key and tolerates deleting twice", async () => {
    const key = `slug/1.0.2/bundle.js`;
    await storage.put(key, Buffer.from("x"));
    await storage.delete(key);
    await storage.delete(key); // no-op
    await expect(storage.get(key)).rejects.toThrow();
  });

  it("builds the public URL served by the API", () => {
    expect(storage.getUrl("slug/1.0.0/bundle.js")).toBe(`${urlPrefix}slug/1.0.0/bundle.js`);
  });

  it("get of a nonexistent key rejects", async () => {
    await expect(storage.get("nao/existe.js")).rejects.toThrow();
  });
});

describe("driver selection", () => {
  it("exposes the driver's full contract", () => {
    for (const {storage} of drivers) {
      for (const method of ["put", "get", "delete", "getUrl"] as const) {
        expect(typeof storage[method]).toBe("function");
      }
    }
  });
});
