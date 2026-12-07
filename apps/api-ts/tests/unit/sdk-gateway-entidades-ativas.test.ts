/**
 * The SDK only delivers to the plugin the entities that are still customers (active
 * and not frozen), unless the plugin asks for `include_inactive=1`.
 */
import { describe, expect, it } from "bun:test";
import { readFiltroDeAtividade } from "@utils/sdk-gateway-data";

describe("readFiltroDeAtividade", () => {
  it("by default only active and not frozen", () => {
    expect(readFiltroDeAtividade({})).toEqual({ isActive: true, frozenAt: null });
  });

  it("include_inactive=1 (or true) releases all", () => {
    expect(readFiltroDeAtividade({ include_inactive: "1" })).toEqual({});
    expect(readFiltroDeAtividade({ include_inactive: "true" })).toEqual({});
  });

  it("any other value keeps the filter", () => {
    expect(readFiltroDeAtividade({ include_inactive: "0" })).toEqual({ isActive: true, frozenAt: null });
    expect(readFiltroDeAtividade({ include_inactive: "" })).toEqual({ isActive: true, frozenAt: null });
  });
});
