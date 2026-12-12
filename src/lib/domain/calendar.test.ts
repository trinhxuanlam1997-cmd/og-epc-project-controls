import { describe, expect, it } from "vitest";
import { FIVE_DAY_WEEK, nthWorkingDay, SIX_DAY_WEEK, workingDaysBetween } from "./calendar";

describe("workingDaysBetween", () => {
  // 2026-01-05 is a Monday.
  it("counts weekdays for a 5-day week (end exclusive)", () => {
    expect(workingDaysBetween("2026-01-05", "2026-01-12", FIVE_DAY_WEEK)).toBe(5);
    expect(workingDaysBetween("2026-01-05", "2026-01-10", FIVE_DAY_WEEK)).toBe(5); // Mon–Fri
    expect(workingDaysBetween("2026-01-10", "2026-01-12", FIVE_DAY_WEEK)).toBe(0); // Sat–Sun
  });

  it("counts a 6-day week across several weeks", () => {
    expect(workingDaysBetween("2026-01-05", "2026-01-26", SIX_DAY_WEEK)).toBe(18);
    expect(workingDaysBetween("2026-01-05", "2026-01-29", SIX_DAY_WEEK)).toBe(21);
  });

  it("returns 0 for empty or reversed ranges", () => {
    expect(workingDaysBetween("2026-01-05", "2026-01-05", SIX_DAY_WEEK)).toBe(0);
    expect(workingDaysBetween("2026-01-10", "2026-01-05", SIX_DAY_WEEK)).toBe(0);
  });

  it("excludes holidays that fall on working days inside the range", () => {
    const holidays = new Set(["2026-01-06", "2026-01-11", "2026-02-01"]); // Tue (counted), Sun (ignored), outside
    expect(workingDaysBetween("2026-01-05", "2026-01-12", FIVE_DAY_WEEK, holidays)).toBe(4);
  });

  it("rejects invalid work weeks", () => {
    expect(() => workingDaysBetween("2026-01-05", "2026-01-12", [7])).toThrow();
  });
});

describe("nthWorkingDay", () => {
  // 2026-01-05 Monday … 2026-01-10 Saturday, 2026-01-11 Sunday.
  it("counts the start day when it is a working day", () => {
    expect(nthWorkingDay("2026-01-05", 1, FIVE_DAY_WEEK)).toBe("2026-01-05");
    expect(nthWorkingDay("2026-01-05", 5, FIVE_DAY_WEEK)).toBe("2026-01-09");
    expect(nthWorkingDay("2026-01-05", 6, FIVE_DAY_WEEK)).toBe("2026-01-12");
    expect(nthWorkingDay("2026-01-05", 6, SIX_DAY_WEEK)).toBe("2026-01-10");
  });
  it("skips non-working start days and holidays", () => {
    expect(nthWorkingDay("2026-01-10", 1, FIVE_DAY_WEEK)).toBe("2026-01-12");
    expect(nthWorkingDay("2026-01-05", 2, FIVE_DAY_WEEK, new Set(["2026-01-06"]))).toBe("2026-01-07");
  });
  it("rounds partial days up and returns the start for zero", () => {
    expect(nthWorkingDay("2026-01-05", 1.5, FIVE_DAY_WEEK)).toBe("2026-01-06");
    expect(nthWorkingDay("2026-01-05", 0, FIVE_DAY_WEEK)).toBe("2026-01-05");
  });
  it("rejects an empty work week", () => {
    expect(() => nthWorkingDay("2026-01-05", 1, [])).toThrow();
  });
});

describe("nthWorkingDay (long durations)", () => {
  it("matches a day-by-day count", () => {
    const slow = (start: string, n: number, week: number[]) => {
      let d = start;
      let c = 0;
      for (;;) {
        if (week.includes(new Date(`${d}T00:00:00Z`).getUTCDay())) {
          c++;
          if (c === n) return d;
        }
        d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      }
    };
    for (const n of [7, 11, 12, 13, 50, 251, 600]) {
      for (const start of ["2026-01-05", "2026-01-10", "2026-01-11"]) {
        expect(nthWorkingDay(start, n, FIVE_DAY_WEEK), `${start} ${n}`).toBe(slow(start, n, [1, 2, 3, 4, 5]));
        expect(nthWorkingDay(start, n, SIX_DAY_WEEK), `${start} ${n} 6d`).toBe(slow(start, n, [1, 2, 3, 4, 5, 6]));
      }
    }
  });
});
