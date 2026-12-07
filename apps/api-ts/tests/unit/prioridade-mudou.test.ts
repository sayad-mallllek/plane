/**
 * When the request CHANGES the ticket's priority. Only the change requires the
 * `issue.priority` action: resending the same value (the form sends everything) is not
 * changing priority. Pure function, no database.
 */
import { describe, expect, it } from "bun:test";
import { isPriorityChange } from "@utils/prioridade";

describe("isPriorityChange", () => {
  it("a missing field changes nothing", () => {
    expect(isPriorityChange("high", undefined)).toBe(false);
  });

  it("the same value is not a change", () => {
    expect(isPriorityChange("high", "high")).toBe(false);
  });

  it("a different value is a change", () => {
    expect(isPriorityChange("none", "urgent")).toBe(true);
  });

  it("a ticket with no stored priority receiving one is a change", () => {
    expect(isPriorityChange(null, "low")).toBe(true);
    expect(isPriorityChange(null, "none")).toBe(false);
  });
});
