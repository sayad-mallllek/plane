/**
 * The chat's revoked session rule is the SAME as api-ts.
 *
 * The chat container does not carry the api-ts code, so the rule (two lines)
 * is repeated in `src/sessao.ts`. This test runs both over the same
 * cases and breaks if one changes without the other.
 */
import { describe, expect, it } from "bun:test";
import { isSessionRevoked, readSessionVersion } from "@/sessao";
import * as apiTs from "@api-ts/utils/session-rules";

const MARCO = new Date("2026-09-22T12:00:00.123Z");

const CASOS: Array<[string, unknown, Date | null | undefined]> = [
  ["never revoked user, token without version", undefined, null],
  ["never revoked user, token with version 0", 0, null],
  ["revoked user, token without version", undefined, MARCO],
  ["current version", MARCO.getTime(), MARCO],
  ["previous version", MARCO.getTime() - 1, MARCO],
  ["version that is not a number", "abc", MARCO],
  ["reference date undefined", 123, undefined],
];

describe("isSessionRevoked of the chat", () => {
  for (const [nome, versao, marco] of CASOS) {
    it(`responds like api-ts: ${nome}`, () => {
      expect(isSessionRevoked(versao, marco)).toBe(apiTs.isSessionRevoked(versao, marco));
    });
  }

  it("reads the version from the same claim as api-ts", () => {
    const payload = { sub: "u1", tv: 42 };
    expect(readSessionVersion(payload)).toBe(apiTs.readSessionVersion(payload));
  });
});
