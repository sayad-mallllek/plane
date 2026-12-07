/**
 * HTTP response helpers — every backend error goes through httpError, so the
 * status and the `detail` field are the contract the frontend reads in the toasts.
 */
import {describe, expect, it} from "bun:test";
import {httpError, ok} from "@utils/response";

describe("httpError", () => {
  it("returns the status and detail as JSON", async () => {
    const res = httpError(404, "Projeto não encontrado.");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.json()).toEqual({detail: "Projeto não encontrado."});
  });

  it("preserves any given status", () => {
    expect(httpError(403, "x").status).toBe(403);
    expect(httpError(400, "x").status).toBe(400);
    expect(httpError(409, "x").status).toBe(409);
  });
});

describe("ok", () => {
  it("responds 200 by default", async () => {
    const res = ok({id: "1"});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({id: "1"});
  });

  it("accepts a custom status (201 on creates)", async () => {
    const res = ok([1, 2, 3], 201);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual([1, 2, 3]);
  });
});
