/**
 * The plugin SDK sends the current workspace on every gateway call. Without this,
 * `sdk.config.get()` (workspace scope by default) received 400, and the data routes,
 * which require `workspace_slug`, also did. `fetch` replaced by a stub.
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { configApi } from "../src/api/config";
import { permissionsApi } from "../src/api/permissions";
import { workerItemsApi } from "../src/api/worker-items";
import { initializeSDK } from "../src/init";

const originalFetch = globalThis.fetch;
let chamadas: string[] = [];

beforeEach(() => {
  chamadas = [];
  globalThis.fetch = mock(async (url: string | URL | Request) => {
    chamadas.push(String(url));
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  permissionsApi.invalidate();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const lastQuery = () => new URL(chamadas.at(-1) ?? "").searchParams;

describe("current workspace", () => {
  it("config.get() without scope sends the current workspace", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1", workspaceSlug: "quality" });
    await configApi.get();
    expect(lastQuery().get("workspace_slug")).toBe("quality");
  });

  it("config.set() sends the current workspace", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1", workspaceSlug: "quality" });
    await configApi.set({ a: 1 });
    expect(lastQuery().get("workspace_slug")).toBe("quality");
  });

  it("data routes receive the current workspace", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1", workspaceSlug: "quality" });
    await workerItemsApi.find();
    await workerItemsApi.findById("i-1");
    expect(chamadas.map((c) => new URL(c).searchParams.get("workspace_slug"))).toEqual(["quality", "quality"]);
  });

  it("the workspace passed in the call prevails", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1", workspaceSlug: "quality" });
    await workerItemsApi.find({ workspace_slug: "outro" });
    expect(lastQuery().get("workspace_slug")).toBe("outro");
  });

  it("permissions.list() without argument uses the current workspace", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1", workspaceSlug: "quality" });
    await permissionsApi.list();
    expect(lastQuery().get("workspace_slug")).toBe("quality");
  });

  it("without a configured workspace, nothing is invented", async () => {
    initializeSDK({ baseUrl: "http://host", pluginId: "p-1" });
    await configApi.get("instance");
    expect(lastQuery().has("workspace_slug")).toBe(false);
  });
});
