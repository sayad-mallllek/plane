/**
 * Draft body: the form sends snake_case (`state_id`, `start_date`) and
 * Prisma stores camelCase. No database.
 */
import { describe, expect, it } from "bun:test";
import { buildDraftData } from "@modules/workspace/rascunho";

describe("buildDraftData", () => {
  it("translates the fields the form sends", () => {
    const data = buildDraftData({
      name: "Rascunho",
      priority: "high",
      state_id: "s1",
      project_id: "p1",
      description_html: "<p>x</p>",
    });
    expect(data).toEqual({
      name: "Rascunho",
      priority: "high",
      stateId: "s1",
      projectId: "p1",
      descriptionHtml: "<p>x</p>",
    });
  });

  it("accepts `state`, the legacy name for the stage", () => {
    expect(buildDraftData({ state: "s2" })).toEqual({ stateId: "s2" });
  });

  it("an empty stage becomes null instead of an invalid uuid", () => {
    expect(buildDraftData({ state_id: "" })).toEqual({ stateId: null });
  });

  it("plain dates get the day boundary", () => {
    const data = buildDraftData({ start_date: "2026-10-01", target_date: "2026-10-09" });
    expect(data.startDate).toBeInstanceOf(Date);
    expect(data.targetDate).toBeInstanceOf(Date);
  });

  it("ignores what was not sent and what the draft does not store", () => {
    expect(buildDraftData({ label_ids: ["l1"], assignee_ids: ["u1"] })).toEqual({});
  });
});
