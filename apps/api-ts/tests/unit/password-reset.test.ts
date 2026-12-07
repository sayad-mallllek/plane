/**
 * Password reset token: only the hash is stored, it is valid once and expires.
 * Pure rules, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  buildResetExpiry,
  decodeUid,
  encodeUid,
  generateResetToken,
  hashResetToken,
  readResetTokenState,
} from "@utils/password-reset";

const AGORA = new Date("2026-09-22T12:00:00Z");

describe("hashResetToken", () => {
  it("is deterministic and never returns the token in plain text", () => {
    const token = generateResetToken();
    expect(hashResetToken(token)).toBe(hashResetToken(token));
    expect(hashResetToken(token)).not.toContain(token);
    expect(hashResetToken(token)).toHaveLength(64);
  });

  it("generated tokens do not repeat and work in a URL", () => {
    const a = generateResetToken();
    expect(a).not.toBe(generateResetToken());
    expect(a).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });
});

describe("buildResetExpiry", () => {
  it("adds the validity minutes", () => {
    expect(buildResetExpiry(AGORA, 60).toISOString()).toBe("2026-09-22T13:00:00.000Z");
  });
});

describe("readResetTokenState", () => {
  const valido = { expiresAt: new Date("2026-09-22T12:30:00Z"), usedAt: null };

  it("a nonexistent token is invalid", () => {
    expect(readResetTokenState(null, AGORA)).toBe("invalid");
  });

  it("an already used token is not valid again", () => {
    expect(readResetTokenState({ ...valido, usedAt: new Date("2026-09-22T11:00:00Z") }, AGORA)).toBe("used");
  });

  it("an expired token is expired", () => {
    expect(readResetTokenState({ ...valido, expiresAt: new Date("2026-09-22T11:59:59Z") }, AGORA)).toBe("expired");
  });

  it("within the deadline and unused it is valid", () => {
    expect(readResetTokenState(valido, AGORA)).toBe("valid");
  });
});

describe("encodeUid / decodeUid", () => {
  it("round trip of the id", () => {
    const id = "019ffadb-aa94-7138-888a-d4ceabd3c2c1";
    expect(decodeUid(encodeUid(id))).toBe(id);
  });

  it("garbage decodes to null", () => {
    expect(decodeUid("%%%")).toBeNull();
    expect(decodeUid(encodeUid("nao-e-uuid"))).toBeNull();
  });
});
