/**
 * Batched query: a large list of ids cannot become a single `IN` (Postgres
 * limits the parameters and Prisma returns P2029).
 */
import { describe, expect, it } from "bun:test";
import { findEmLotes } from "@modules/reports/comum/lotes";

describe("findEmLotes", () => {
  it("splits the list into batches of the requested size and concatenates in order", async () => {
    const lotes: number[][] = [];
    const resultado = await findEmLotes([1, 2, 3, 4, 5], 2, async (lote) => {
      lotes.push(lote);
      return lote.map((n) => n * 10);
    });
    expect(lotes).toEqual([[1, 2], [3, 4], [5]]);
    expect(resultado).toEqual([10, 20, 30, 40, 50]);
  });

  it("an empty list queries nothing", async () => {
    let chamadas = 0;
    expect(await findEmLotes([], 100, async () => (chamadas++, [1]))).toEqual([]);
    expect(chamadas).toBe(0);
  });
});
