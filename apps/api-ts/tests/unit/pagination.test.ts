/**
 * Cursor pagination — format "limit:page:is_prev" inherited from Django's
 * OffsetPaginator. The frontend navigates by sending back `next_cursor`/`prev_cursor`, so
 * any deviation here breaks navigation of all paginated listings.
 */
import {describe, expect, it} from "bun:test";
import {buildCursor, paginate} from "@utils/pagination";

const ITEMS = Array.from({length: 25}, (_, i) => ({id: i}));

function source(items = ITEMS) {
  return {
    query: async (skip: number, take: number) => items.slice(skip, skip + take),
    count: async () => items.length,
  };
}

describe("buildCursor", () => {
  it("serializes limit, page, and backward flag", () => {
    expect(buildCursor(20, 3, false)).toBe("20:3:0");
    expect(buildCursor(20, 3, true)).toBe("20:3:1");
  });
});

describe("paginate", () => {
  it("uses perPage and reports whether a next page exists", async () => {
    const page = await paginate({...source(), perPage: 10});
    expect(page.results).toHaveLength(10);
    expect(page.total_count).toBe(25);
    expect(page.total_results).toBe(25);
    expect(page.next_cursor).toBe("10:1:0");
    expect(page.prev_cursor).toBe("10:0:1");
    expect(page.next_page_results).toBe(true);
    expect(page.prev_page_results).toBe(false);
  });

  it("navigates to the next page using the returned cursor", async () => {
    const first = await paginate({...source(), perPage: 10});
    const second = await paginate({...source(), cursor: first.next_cursor});
    expect((second.results as {id: number}[])[0].id).toBe(10);
    expect(second.prev_page_results).toBe(true);
    expect(second.next_page_results).toBe(true);

    const third = await paginate({...source(), cursor: second.next_cursor});
    expect(third.results).toHaveLength(5);
    expect(third.next_page_results).toBe(false);
    expect(third.prev_page_results).toBe(true);
  });

  it("caps perPage at 1000", async () => {
    const page = await paginate({...source(), perPage: 99999});
    expect(page.next_cursor).toBe("1000:1:0");
  });

  it("assumes 100 per page when perPage is not provided", async () => {
    const page = await paginate(source());
    expect(page.results).toHaveLength(25);
    expect(page.next_cursor).toBe("100:1:0");
  });

  it("ignores a malformed cursor and falls back to the default", async () => {
    const page = await paginate({...source(), cursor: "lixo", perPage: 5});
    expect(page.next_cursor).toBe("100:1:0");
    expect(page.results).toHaveLength(100 > 25 ? 25 : 100);
  });

  it("tolerates a non-numeric limit inside the cursor", async () => {
    const page = await paginate({...source(), cursor: "abc:2:0"});
    expect(page.next_cursor).toBe("100:3:0");
    expect(page.results).toHaveLength(0);
  });

  it("applies transform to the results without changing the counters", async () => {
    const page = await paginate({
      ...source(),
      perPage: 3,
      transform: (items) => (items as {id: number}[]).map((i) => i.id),
    });
    expect(page.results).toEqual([0, 1, 2]);
    expect(page.total_count).toBe(25);
  });

  it("returns an empty list when there are no records", async () => {
    const page = await paginate(source([]));
    expect(page.results).toEqual([]);
    expect(page.total_count).toBe(0);
    expect(page.next_page_results).toBe(false);
  });

  it("sets prev_page_results on the first page of a backward cursor", async () => {
    const page = await paginate({...source(), cursor: "5:1:1"});
    expect(page.prev_page_results).toBe(true);
    expect(page.prev_cursor).toBe("5:0:1");
  });
});
