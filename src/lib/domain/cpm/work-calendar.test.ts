import { describe, expect, it } from "vitest";
import { addWork, CALENDAR_24H, isWorkingDay, snapFinish, snapFinishBack, snapStart, snapStartBack, workBetween, type WorkCalendar } from "./work-calendar";

// 2026-01-05 is a Monday.
const FIVE: WorkCalendar = { code: "5D", workWeek: [1, 2, 3, 4, 5], holidays: new Set() };
const FIVE_HOL: WorkCalendar = { code: "5DH", workWeek: [1, 2, 3, 4, 5], holidays: new Set(["2026-01-07"]) };

describe("work calendar", () => {
  it("working days and holidays", () => {
    expect(isWorkingDay(FIVE, "2026-01-10")).toBe(false);
    expect(isWorkingDay(FIVE_HOL, "2026-01-07")).toBe(false);
    expect(isWorkingDay(CALENDAR_24H, "2026-01-10")).toBe(true);
  });

  it("snaps start points to working mornings and finish points after working days", () => {
    expect(snapStart(FIVE, "2026-01-10")).toBe("2026-01-12");
    expect(snapStartBack(FIVE, "2026-01-11")).toBe("2026-01-09");
    expect(snapFinish(FIVE, "2026-01-11")).toBe("2026-01-13"); // after Mon 12
    expect(snapFinish(FIVE, "2026-01-10")).toBe("2026-01-10"); // after Fri 9
    expect(snapFinishBack(FIVE, "2026-01-12")).toBe("2026-01-10");
  });

  it("moves forward and backward by working days", () => {
    expect(addWork(FIVE, "2026-01-05", 5)).toBe("2026-01-10"); // Mon–Fri → finish point Sat
    expect(addWork(FIVE, "2026-01-10", 2)).toBe("2026-01-14"); // Mon, Tue → Wed morning
    expect(addWork(FIVE, "2026-01-10", -2)).toBe("2026-01-08"); // Fri, Thu → Thu morning
    expect(addWork(FIVE_HOL, "2026-01-05", 5)).toBe("2026-01-13"); // holiday on Wed
    expect(addWork(FIVE, "2026-01-05", 0)).toBe("2026-01-05");
  });

  it("counts working days between points (signed)", () => {
    expect(workBetween(FIVE, "2026-01-05", "2026-01-12")).toBe(5);
    expect(workBetween(FIVE, "2026-01-12", "2026-01-05")).toBe(-5);
    expect(workBetween(FIVE_HOL, "2026-01-05", "2026-01-12")).toBe(4);
  });

  it("working exceptions (P6): a worked Saturday or holiday counts as a working day", () => {
    const cal: WorkCalendar = { code: "5DX", workWeek: [1, 2, 3, 4, 5], holidays: new Set(["2026-01-07"]), workingDays: new Set(["2026-01-10", "2026-01-07"]) };
    expect(isWorkingDay(cal, "2026-01-10")).toBe(true);
    expect(isWorkingDay(cal, "2026-01-07")).toBe(true);
    expect(isWorkingDay(cal, "2026-01-11")).toBe(false);
    expect(addWork(cal, "2026-01-05", 6)).toBe("2026-01-11"); // Mon–Sat
    expect(workBetween(cal, "2026-01-05", "2026-01-12")).toBe(6);
    expect(snapStart(cal, "2026-01-10")).toBe("2026-01-10");
  });

  it("rejects a calendar without working days", () => {
    expect(() => snapStart({ code: "X", workWeek: [], holidays: new Set() }, "2026-01-05")).toThrow();
  });
});

describe("indexed calendar = day-by-day reference (randomised)", () => {
  it("snap / addWork / workBetween agree on random calendars, dates and moves", async () => {
    const { createRandom } = await import("@/lib/sample-data/random");
    const wc = await import("./work-calendar");
    const ref = wc.referenceCalendarMath;
    const rnd = createRandom(4242);
    const day = (offset: number) => new Date(Date.UTC(2025, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
    for (let c = 0; c < 12; c++) {
      const week = [0, 1, 2, 3, 4, 5, 6].filter(() => rnd.next() < 0.75);
      if (week.length === 0) week.push(3);
      const holidays = new Set(Array.from({ length: rnd.int(0, 40) }, () => day(rnd.int(0, 1500))));
      // Some calendars also have working exceptions (P6), some of them on holidays.
      const workingDays = new Set(c % 2 === 0 ? Array.from({ length: rnd.int(0, 30) }, () => day(rnd.int(0, 1500))) : [...holidays].slice(0, 3));
      const cal = { code: `R${c}`, workWeek: week, holidays, workingDays };
      for (let k = 0; k < 300; k++) {
        const p = day(rnd.int(0, 1500));
        const q = day(rnd.int(0, 1500));
        const n = rnd.int(-120, 120);
        expect(wc.snapStart(cal, p), `snapStart ${p}`).toBe(ref.snapStart(cal, p));
        expect(wc.snapStartBack(cal, p), `snapStartBack ${p}`).toBe(ref.snapStartBack(cal, p));
        expect(wc.snapFinish(cal, p), `snapFinish ${p}`).toBe(ref.snapFinish(cal, p));
        expect(wc.snapFinishBack(cal, p), `snapFinishBack ${p}`).toBe(ref.snapFinishBack(cal, p));
        expect(wc.addWork(cal, p, n), `addWork ${p} ${n}`).toBe(ref.addWork(cal, p, n));
        expect(wc.workBetween(cal, p, q), `workBetween ${p} ${q}`).toBe(ref.workBetween(cal, p, q));
      }
    }
  });

  it("falls back to the reference outside 1950–2150 and keeps the errors", async () => {
    const wc = await import("./work-calendar");
    const cal = { code: "5D", workWeek: [1, 2, 3, 4, 5], holidays: new Set<string>() };
    expect(wc.addWork(cal, "2149-12-30", 5)).toBe(wc.referenceCalendarMath.addWork(cal, "2149-12-30", 5));
    expect(wc.snapStart(cal, "1940-06-01")).toBe("1940-06-03");
    expect(() => wc.snapStart({ code: "X", workWeek: [], holidays: new Set() }, "2026-01-01")).toThrow(/no working days/);
  });
});
