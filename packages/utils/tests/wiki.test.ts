/**
 * Workspace wiki: building the tree from the flat list the API
 * returns, a page's position when moving/reordering, valid
 * "move to" targets, and a page's address (wiki or system). Pure functions.
 */
import { describe, expect, it } from "bun:test";
import { getPageName } from "../src/page";
import {
  buildWikiTree,
  getPaginaPath,
  getSortOrderBetween,
  getWikiMoveTargets,
  getWikiPageAncestors,
} from "../src/wiki";

type P = { id: string; parent_id: string | null; sort_order: number; name: string };
const p = (id: string, parent_id: string | null, sort_order: number): P => ({ id, parent_id, sort_order, name: id });

describe("buildWikiTree", () => {
  it("builds the hierarchy and sorts siblings by sort_order", () => {
    const arvore = buildWikiTree([p("b", null, 20), p("a", null, 10), p("a2", "a", 2), p("a1", "a", 1)]);
    expect(arvore.map((n) => n.page.id)).toEqual(["a", "b"]);
    expect(arvore[0].children.map((n) => n.page.id)).toEqual(["a1", "a2"]);
    expect(arvore[1].children).toEqual([]);
  });

  it("a child whose parent is not in the list moves up to the root", () => {
    const arvore = buildWikiTree([p("orfa", "sumiu", 1), p("raiz", null, 2)]);
    expect(arvore.map((n) => n.page.id)).toEqual(["orfa", "raiz"]);
  });

  it("a cycle stored in the database does not block building: the pages move up to the root", () => {
    const arvore = buildWikiTree([p("x", "y", 1), p("y", "x", 2)]);
    expect(arvore.map((n) => n.page.id).toSorted()).toEqual(["x", "y"]);
  });
});

describe("getSortOrderBetween", () => {
  it("sits in the middle of the two neighbors", () => {
    expect(getSortOrderBetween(10, 20)).toBe(15);
  });

  it("at the start it goes before the first; at the end, after the last", () => {
    expect(getSortOrderBetween(undefined, 100)).toBeLessThan(100);
    expect(getSortOrderBetween(100, undefined)).toBeGreaterThan(100);
  });

  it("without neighbors it uses a positive initial value", () => {
    expect(getSortOrderBetween(undefined, undefined)).toBeGreaterThan(0);
  });
});

describe("getWikiMoveTargets", () => {
  const paginas = [p("a", null, 1), p("a1", "a", 1), p("a11", "a1", 1), p("b", null, 2)];

  it("does not offer the page itself nor its descendants", () => {
    expect(getWikiMoveTargets(paginas, "a").map((x) => x.id)).toEqual(["b"]);
    expect(getWikiMoveTargets(paginas, "a1").map((x) => x.id)).toEqual(["a", "b"]);
  });
});

describe("getWikiPageAncestors", () => {
  it("returns from the top down to the direct parent", () => {
    const paginas = [p("a", null, 1), p("a1", "a", 1), p("a11", "a1", 1)];
    expect(getWikiPageAncestors(paginas, "a11").map((x) => x.id)).toEqual(["a", "a1"]);
    expect(getWikiPageAncestors(paginas, "a")).toEqual([]);
  });
});

describe("getPaginaPath", () => {
  it("a page without a system opens in the wiki", () => {
    expect(getPaginaPath({ workspaceSlug: "q", pageId: "1", projectIds: [] })).toBe("/q/wiki/1");
  });

  it("a system page opens in the system; prefers the current system when the page is in it", () => {
    expect(getPaginaPath({ workspaceSlug: "q", pageId: "1", projectIds: ["p1", "p2"] })).toBe("/q/projects/p1/pages/1");
    expect(getPaginaPath({ workspaceSlug: "q", pageId: "1", projectIds: ["p1", "p2"], currentProjectId: "p2" })).toBe(
      "/q/projects/p2/pages/1"
    );
  });
});

describe("getPageName", () => {
  it("a page without a name appears as Untitled", () => {
    expect(getPageName("")).toBe("Untitled");
    expect(getPageName("  ")).toBe("Untitled");
    expect(getPageName("Processos")).toBe("Processos");
  });
});
