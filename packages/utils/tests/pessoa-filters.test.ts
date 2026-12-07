/**
 * Person shortcuts — "My issues" (`assignee_id`) and "Opened by me"
 * (`created_by_id`). Both share the same decision: turn the current
 * user on/off in a condition without erasing the rest of the filter.
 *
 * The case that fails silently is turning it off when the user is the only one in the list:
 * leaving the condition empty makes the listing return ZERO issues, and the person reads
 * that as "I have nothing", not as "the filter broke".
 */
import { describe, expect, it } from "bun:test";
import {
  PESSOA_FILTER_PROPERTY,
  isCurrentUserSelected,
  resolvePessoaFilterAction,
  toPessoaList,
} from "../src/work-item-filters/pessoa-filters";

const EU = "user-1";
const OUTRO = "user-2";

describe("PESSOA_FILTER_PROPERTY", () => {
  it("points to the properties the backend understands", () => {
    expect(PESSOA_FILTER_PROPERTY.ASSIGNEE).toBe("assignee_id");
    expect(PESSOA_FILTER_PROPERTY.CREATED_BY).toBe("created_by_id");
  });
});

describe("toPessoaList", () => {
  it("normalizes the formats the condition can store", () => {
    expect(toPessoaList([EU, OUTRO])).toEqual([EU, OUTRO]);
    expect(toPessoaList(EU)).toEqual([EU]);
    expect(toPessoaList(undefined)).toEqual([]);
    expect(toPessoaList(null)).toEqual([]);
    expect(toPessoaList("")).toEqual([]);
  });

  it("drops holes left by a newly created condition", () => {
    expect(toPessoaList([EU, "", undefined])).toEqual([EU]);
  });
});

describe("isCurrentUserSelected", () => {
  it("is true only when there is a user and they are in the list", () => {
    expect(isCurrentUserSelected([EU, OUTRO], EU)).toBe(true);
    expect(isCurrentUserSelected([OUTRO], EU)).toBe(false);
    expect(isCurrentUserSelected([EU], undefined)).toBe(false);
  });
});

describe("resolvePessoaFilterAction", () => {
  it("does nothing when no user is loaded", () => {
    expect(resolvePessoaFilterAction([], undefined, false)).toEqual({ type: "noop" });
  });

  it("turning it on without the condition creates it with the current user", () => {
    expect(resolvePessoaFilterAction([], EU, false)).toEqual({ type: "add", values: [EU] });
  });

  it("turning it on over someone else's choice adds, does not replace", () => {
    // Preserving the choice is the point of the shortcut: it composes, the model replaces.
    expect(resolvePessoaFilterAction([OUTRO], EU, true)).toEqual({ type: "update", values: [OUTRO, EU] });
  });

  it("turning it off when I am the only one REMOVES the condition", () => {
    expect(resolvePessoaFilterAction([EU], EU, true)).toEqual({ type: "remove" });
  });

  it("turning it off with other people in the list removes only me", () => {
    expect(resolvePessoaFilterAction([EU, OUTRO], EU, true)).toEqual({ type: "update", values: [OUTRO] });
  });

  it("turning it on and then off returns the filter to its original state", () => {
    const original = [OUTRO];
    const ligado = resolvePessoaFilterAction(original, EU, true);
    expect(ligado).toEqual({ type: "update", values: [OUTRO, EU] });
    const desligado = resolvePessoaFilterAction((ligado as { values: string[] }).values, EU, true);
    expect(desligado).toEqual({ type: "update", values: original });
  });

  it("an existing but still empty condition is treated as turning it on from scratch", () => {
    expect(resolvePessoaFilterAction([], EU, true)).toEqual({ type: "update", values: [EU] });
  });

  it("the two shortcuts are independent: the decision only looks at its own list", () => {
    // "My issues" turned on must not influence "Opened by me".
    const responsaveis = [EU];
    const criadores: string[] = [];
    expect(resolvePessoaFilterAction(responsaveis, EU, true)).toEqual({ type: "remove" });
    expect(resolvePessoaFilterAction(criadores, EU, false)).toEqual({ type: "add", values: [EU] });
  });
});
