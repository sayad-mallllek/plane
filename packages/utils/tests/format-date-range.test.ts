/**
 * The "start - due" pill on cards. It gained an hour because some issues
 * are due at a time, not a day — but the same label is used by cycles and
 * modules, which never have an hour.
 *
 * What breaks silently here is visual regression: any change in the
 * output WITHOUT an hour repaints cycles, modules, and all legacy issues at once.
 * That is why cases without an hour are locked character by character.
 */
import { describe, expect, it } from "bun:test";
import { formatDateRange } from "../src/datetime";

/** Local day, without going through a string, so the test does not depend on the machine's time zone. */
const dia = (year: number, month: number, day: number, hours = 0, minutes = 0) =>
  new Date(year, month - 1, day, hours, minutes);

describe("formatDateRange without hour", () => {
  it("condenses repeated day, month, and year", () => {
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 1, 28))).toBe("24 - 28 Jan 2025");
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 2, 6))).toBe("24 Jan - 06 Feb 2025");
    expect(formatDateRange(dia(2024, 12, 28), dia(2025, 1, 4))).toBe("28 Dec 2024 - 04 Jan 2025");
  });

  it("accepts a half interval", () => {
    expect(formatDateRange(dia(2025, 1, 24), null)).toBe("24 Jan 2025");
    expect(formatDateRange(null, dia(2025, 1, 28))).toBe("28 Jan 2025");
    expect(formatDateRange(null, null)).toBe("");
  });

  it("treats midnight and 23:59 as 'the whole day', without showing an hour", () => {
    // These are the times that cycles, modules, and old issues carry.
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 1, 28, 0, 0))).toBe("24 - 28 Jan 2025");
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 1, 28, 23, 59))).toBe("24 - 28 Jan 2025");
  });
});

describe("formatDateRange with an hour in the due date", () => {
  it("appends the hour as a suffix to the whole range", () => {
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 1, 28, 14, 0))).toBe("24 - 28 Jan 2025 · 14:00");
    expect(formatDateRange(dia(2025, 1, 24), dia(2025, 2, 6, 9, 30))).toBe("24 Jan - 06 Feb 2025 · 09:30");
    expect(formatDateRange(dia(2024, 12, 28), dia(2025, 1, 4, 18, 45))).toBe("28 Dec 2024 - 04 Jan 2025 · 18:45");
  });

  it("shows the hour also when only the due date exists", () => {
    expect(formatDateRange(null, dia(2025, 1, 28, 14, 0))).toBe("28 Jan 2025 · 14:00");
  });

  it("ignores the hour of the start — only the due date is an instant", () => {
    expect(formatDateRange(dia(2025, 1, 24, 10, 0), dia(2025, 1, 28))).toBe("24 - 28 Jan 2025");
  });
});
