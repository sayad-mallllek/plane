/**
 * Yearly issue number ("12-2026") on screen and the "Unread only" filter.
 *
 * The legacy SAC number already appeared in its own badge. An issue migrated with
 * legacy N-YYYY receives the SAME number as the yearly number; showing both would be
 * the same number twice. The legacy badge only remains when it is different.
 */
import { describe, expect, it } from "bun:test";
import { EIssueLayoutTypes } from "@plane/types";
import { getComputedDisplayFilters, getNumerosDoChamado, handleIssueQueryParamsByLayout } from "../src/work-item/base";

describe("getNumerosDoChamado", () => {
  it("shows the yearly number", () => {
    expect(getNumerosDoChamado({ ticket_number: "12-2026", legacy_ticket_number: null })).toEqual({
      numero: "12-2026",
      legado: null,
    });
  });

  it("does not repeat the legacy number when it is the yearly number itself", () => {
    expect(getNumerosDoChamado({ ticket_number: "500-2023", legacy_ticket_number: "500-2023" })).toEqual({
      numero: "500-2023",
      legado: null,
    });
  });

  it("keeps the legacy number when it is another number", () => {
    expect(getNumerosDoChamado({ ticket_number: "7-2026", legacy_ticket_number: "458325" })).toEqual({
      numero: "7-2026",
      legado: "458325",
    });
  });

  it("an issue without a number yet shows nothing", () => {
    expect(getNumerosDoChamado({})).toEqual({ numero: null, legado: null });
  });
});

describe("unread filter", () => {
  it("survives the display filter computation", () => {
    expect(getComputedDisplayFilters({ unread: true }).unread).toBe(true);
    expect(getComputedDisplayFilters({ layout: EIssueLayoutTypes.LIST }).unread).toBe(false);
  });

  it("goes in the request of issue lists and My issues", () => {
    for (const layout of [EIssueLayoutTypes.LIST, EIssueLayoutTypes.KANBAN, EIssueLayoutTypes.SPREADSHEET]) {
      expect(handleIssueQueryParamsByLayout(layout, "issues")).toContain("unread");
      expect(handleIssueQueryParamsByLayout(layout, "my_issues")).toContain("unread");
    }
  });
});
