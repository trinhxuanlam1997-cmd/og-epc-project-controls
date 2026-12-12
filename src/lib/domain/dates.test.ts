import { describe, expect, it } from "vitest";
import {
  addDays,
  compareDates,
  diffDays,
  isIsoDate,
  maxDate,
  minDate,
  nextWeekday,
  toUtcMs,
  weeklyDates,
} from "./dates";

describe("dates", () => {
  it("validates ISO dates including calendar correctness", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-3")).toBe(false);
    expect(isIsoDate("not-a-date")).toBe(false);
  });

  it("throws on invalid dates instead of silently producing NaN", () => {
    expect(() => toUtcMs("2026-13-01")).toThrow(/Invalid ISO date/);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("computes signed calendar-day differences", () => {
    expect(diffDays("2026-01-01", "2026-01-31")).toBe(30);
    expect(diffDays("2026-01-31", "2026-01-01")).toBe(-30);
  });

  it("compares, min and max dates", () => {
    expect(compareDates("2026-01-02", "2026-01-01")).toBeGreaterThan(0);
    expect(maxDate(["2026-01-02", "2026-05-01", "2025-12-31"])).toBe("2026-05-01");
    expect(minDate(["2026-01-02", "2026-05-01", "2025-12-31"])).toBe("2025-12-31");
    expect(() => maxDate([])).toThrow();
  });

  it("builds weekly date series inclusive of start", () => {
    expect(weeklyDates("2026-01-02", "2026-01-20")).toEqual(["2026-01-02", "2026-01-09", "2026-01-16"]);
    expect(weeklyDates("2026-01-20", "2026-01-02")).toEqual([]);
  });

  it("finds the next given weekday", () => {
    // 2026-12-07 is a Monday; next Friday (5) is 2026-12-11.
    expect(nextWeekday("2026-12-07", 5)).toBe("2026-12-11");
    expect(nextWeekday("2026-12-11", 5)).toBe("2026-12-11");
  });
});
