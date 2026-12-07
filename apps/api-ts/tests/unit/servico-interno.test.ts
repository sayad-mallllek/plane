/**
 * Service authentication (chat → api-ts): the shared token in
 * `CHAT_SERVICE_TOKEN`, compared in constant time. No database.
 */
import { describe, expect, it } from "bun:test";
import {
  isServiceTokenValid,
  readServiceToken,
  requireServiceToken,
  SERVICE_TOKEN_HEADER,
} from "@utils/servico-interno";

describe("readServiceToken", () => {
  it("reads CHAT_SERVICE_TOKEN from the given environment", () => {
    expect(readServiceToken({ CHAT_SERVICE_TOKEN: "abc" })).toBe("abc");
  });

  it("a missing or blank variable means no token", () => {
    expect(readServiceToken({})).toBeUndefined();
    expect(readServiceToken({ CHAT_SERVICE_TOKEN: "   " })).toBeUndefined();
  });
});

describe("isServiceTokenValid", () => {
  it("accepts the token equal to the configured one", () => {
    expect(isServiceTokenValid("segredo-longo-123", "segredo-longo-123")).toBe(true);
  });

  it("rejects a different, empty or missing token", () => {
    expect(isServiceTokenValid("segredo-longo-124", "segredo-longo-123")).toBe(false);
    expect(isServiceTokenValid("", "segredo-longo-123")).toBe(false);
    expect(isServiceTokenValid(undefined, "segredo-longo-123")).toBe(false);
    expect(isServiceTokenValid("segredo", "segredo-longo-123")).toBe(false);
  });

  it("with no token configured, nothing passes (not even empty with empty)", () => {
    expect(isServiceTokenValid("", "")).toBe(false);
    expect(isServiceTokenValid(undefined, undefined)).toBe(false);
  });
});

describe("requireServiceToken", () => {
  it("route disabled when the server has no token: 503", () => {
    expect(() => requireServiceToken({ [SERVICE_TOKEN_HEADER]: "x" }, undefined)).toThrow(
      expect.objectContaining({ status: 503 })
    );
  });

  it("wrong token: 401", () => {
    expect(() => requireServiceToken({ [SERVICE_TOKEN_HEADER]: "x" }, "y")).toThrow(
      expect.objectContaining({ status: 401 })
    );
  });

  it("the right token passes", () => {
    expect(() => requireServiceToken({ [SERVICE_TOKEN_HEADER]: "y" }, "y")).not.toThrow();
  });
});
