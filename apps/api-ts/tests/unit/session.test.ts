/**
 * Session revocation by `users.token_updated_at`: the JWT carries the session
 * version (`tv`) and stops being valid when the user's version changes. No database.
 */
import { describe, expect, it } from "bun:test";
import { decodeJwt } from "jose";
import { isSessionRevoked, readSessionVersion, signSessionToken } from "@utils/session";

describe("isSessionRevoked", () => {
  const MARCO = new Date("2026-09-22T12:00:00.123Z");

  it("a never-revoked user accepts a token without a version (sessions from before the feature)", () => {
    expect(isSessionRevoked(undefined, null)).toBe(false);
    expect(isSessionRevoked(0, null)).toBe(false);
  });

  it("a token without a version fails when the user is revoked", () => {
    expect(isSessionRevoked(undefined, MARCO)).toBe(true);
  });

  it("a token of the current version is valid; of a previous version, it is not", () => {
    expect(isSessionRevoked(MARCO.getTime(), MARCO)).toBe(false);
    expect(isSessionRevoked(MARCO.getTime() - 1, MARCO)).toBe(true);
  });

  it("a version that is not a number is treated as revoked when there is a timestamp", () => {
    expect(isSessionRevoked("abc", MARCO)).toBe(true);
  });
});

describe("signSessionToken", () => {
  it("stores sub, email and the session version", async () => {
    const marco = new Date("2026-09-22T12:00:00.500Z");
    const token = await signSessionToken({ id: "u1", email: "a@a.test", tokenUpdatedAt: marco });
    const payload = decodeJwt(token);
    expect(payload.sub).toBe("u1");
    expect(payload.email).toBe("a@a.test");
    expect(readSessionVersion(payload)).toBe(marco.getTime());
  });

  it("a user without a timestamp gets version 0", async () => {
    const token = await signSessionToken({ id: "u1", email: "a@a.test", tokenUpdatedAt: null });
    expect(readSessionVersion(decodeJwt(token))).toBe(0);
  });
});
