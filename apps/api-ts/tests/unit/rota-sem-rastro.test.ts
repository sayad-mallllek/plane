/**
 * Routes that cannot leave a trace of who called them (the anonymous report). The
 * authentication middleware uses this to avoid recording the API key's "last use",
 * which is a precise instant next to the user. No database.
 */
import { describe, expect, it } from "bun:test";
import { isRotaSemRastro } from "@utils/rota-sem-rastro";

describe("isRotaSemRastro", () => {
  it("registering a report leaves no trace", () => {
    expect(isRotaSemRastro("POST", "/api/v1/workspaces/quality/denuncias/")).toBe(true);
    expect(isRotaSemRastro("POST", "/api/v1/workspaces/quality/denuncias")).toBe(true);
  });

  it("reading the list and any other route stay normal", () => {
    expect(isRotaSemRastro("GET", "/api/v1/workspaces/quality/denuncias/")).toBe(false);
    expect(isRotaSemRastro("POST", "/api/v1/workspaces/quality/mural/")).toBe(false);
    expect(isRotaSemRastro("POST", "/api/v1/workspaces/quality/denuncias/x/")).toBe(false);
  });
});
