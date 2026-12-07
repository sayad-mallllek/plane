/**
 * Token bucket used on sensitive routes (magic link, password reset).
 * Each test uses its own key because the bucket is global to the process.
 */
import {describe, expect, it} from "bun:test";
import {checkRateLimit, pruneStaleBuckets} from "@utils/rate-limiter";

const key = (name: string) => `${name}-${Math.random().toString(36).slice(2)}`;

describe("checkRateLimit", () => {
  it("allows exactly maxRequests calls in the window", () => {
    const k = key("burst");
    const results = Array.from({length: 5}, () => checkRateLimit(k, 5, 60_000));
    expect(results).toEqual([true, true, true, true, true]);
    expect(checkRateLimit(k, 5, 60_000)).toBe(false);
  });

  it("keeps blocking while the window has not expired", () => {
    const k = key("blocked");
    for (let i = 0; i < 3; i++) checkRateLimit(k, 3, 60_000);
    expect(checkRateLimit(k, 3, 60_000)).toBe(false);
    expect(checkRateLimit(k, 3, 60_000)).toBe(false);
  });

  it("refills tokens when the window is short enough", async () => {
    const k = key("refill");
    for (let i = 0; i < 2; i++) checkRateLimit(k, 2, 10);
    expect(checkRateLimit(k, 2, 10)).toBe(false);
    await new Promise((r) => setTimeout(r, 30));
    expect(checkRateLimit(k, 2, 10)).toBe(true);
  });

  it("isolates buckets by key", () => {
    const a = key("a");
    const b = key("b");
    expect(checkRateLimit(a, 1)).toBe(true);
    expect(checkRateLimit(a, 1)).toBe(false);
    expect(checkRateLimit(b, 1)).toBe(true);
  });

  it("uses 5 requests per minute as the default", () => {
    const k = key("default");
    for (let i = 0; i < 5; i++) expect(checkRateLimit(k)).toBe(true);
    expect(checkRateLimit(k)).toBe(false);
  });
});

describe("pruneStaleBuckets", () => {
  it("discards idle buckets and allows the key again", async () => {
    const k = key("stale");
    expect(checkRateLimit(k, 1)).toBe(true);
    expect(checkRateLimit(k, 1)).toBe(false);

    await new Promise((r) => setTimeout(r, 10));
    expect(pruneStaleBuckets(5)).toBeGreaterThan(0);
    // bucket recreated from scratch → allows again
    expect(checkRateLimit(k, 1)).toBe(true);
  });

  it("preserves recent buckets", () => {
    const k = key("fresh");
    checkRateLimit(k, 2);
    pruneStaleBuckets(60_000);
    expect(checkRateLimit(k, 2)).toBe(true);
    expect(checkRateLimit(k, 2)).toBe(false);
  });

  it("removes nothing when there are no old buckets", () => {
    pruneStaleBuckets(60_000);
    expect(pruneStaleBuckets(60_000)).toBe(0);
  });
});
