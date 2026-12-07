/**
 * Grouping of the action catalog coming from the API for the Roles screen. Pure.
 * Run with `bun test core/components/roles`.
 */
import { describe, expect, it } from "bun:test";
import { groupActionCatalog } from "./group-action-catalog";

const acao = (key: string, group: string) => ({ key, label: key, group, scope: "project" as const });

describe("groupActionCatalog", () => {
  it("keeps the arrival order of groups and actions", () => {
    const grupos = groupActionCatalog([acao("a", "Chamados"), acao("b", "Chat"), acao("c", "Chamados")]);
    expect(grupos.map((g) => g.label)).toEqual(["Chamados", "Chat"]);
    expect(grupos[0].actions.map((a) => a.key)).toEqual(["a", "c"]);
  });

  it("an empty catalog generates no group", () => {
    expect(groupActionCatalog([])).toEqual([]);
  });
});
