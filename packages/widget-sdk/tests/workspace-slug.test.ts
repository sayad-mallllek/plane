/**
 * The widget SDK sends the current workspace on every gateway call: the data routes
 * require `workspace_slug`. `fetch` replaced by a stub.
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { entitiesApi } from "../src/api/entities";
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
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const slugs = () => chamadas.map((c) => new URL(c).searchParams.get("workspace_slug"));

describe("current workspace", () => {
  it("list and find by id receive the current workspace", async () => {
    initializeSDK({ baseUrl: "http://host", widgetId: "w-1", workspaceSlug: "quality" });
    await workerItemsApi.find();
    await entitiesApi.findById("e-1");
    expect(slugs()).toEqual(["quality", "quality"]);
  });

  it("the workspace passed in the call prevails", async () => {
    initializeSDK({ baseUrl: "http://host", widgetId: "w-1", workspaceSlug: "quality" });
    await workerItemsApi.find({ workspace_slug: "outro" });
    expect(slugs()).toEqual(["outro"]);
  });

  it("without a configured workspace, nothing is invented", async () => {
    initializeSDK({ baseUrl: "http://host", widgetId: "w-1" });
    await workerItemsApi.find();
    expect(slugs()).toEqual([null]);
  });
});
