import { describe, expect, it } from "vitest";
import { buildManpowerHistogram, currentHeadcountOn, headcountByGroup, isActiveOn, plannedHeadcountOn } from "./manpower";
import { makeActivity } from "./test-fixtures";

const activities = [
  makeActivity({ id: "1", discipline: "Piping", plannedHeadcount: 20, currentHeadcount: 15 }),
  makeActivity({
    id: "2",
    discipline: "Civil",
    plannedStart: "2026-01-10",
    plannedFinish: "2026-01-20",
    currentStart: "2026-01-12",
    currentFinish: "2026-01-25",
    plannedHeadcount: 30,
    currentHeadcount: 25,
  }),
];

describe("manpower", () => {
  it("checks inclusive activity windows", () => {
    expect(isActiveOn("2026-01-01", "2026-01-11", "2026-01-01")).toBe(true);
    expect(isActiveOn("2026-01-01", "2026-01-11", "2026-01-11")).toBe(true);
    expect(isActiveOn("2026-01-01", "2026-01-11", "2026-01-12")).toBe(false);
  });

  it("sums planned and current headcount on a date", () => {
    expect(plannedHeadcountOn(activities, "2026-01-10")).toBe(50);
    expect(currentHeadcountOn(activities, "2026-01-10")).toBe(15);
    expect(currentHeadcountOn(activities, "2026-01-12")).toBe(25);
  });

  it("builds a histogram with actuals only up to the reporting date", () => {
    const weeks = buildManpowerHistogram(activities, ["2026-01-05", "2026-01-12", "2026-01-19"], "2026-01-12", (a) => a.discipline);
    expect(weeks[0]).toEqual({ date: "2026-01-05", planned: 20, actualByGroup: { Piping: 15 }, actualTotal: 15 });
    expect(weeks[1]).toEqual({ date: "2026-01-12", planned: 30, actualByGroup: { Civil: 25 }, actualTotal: 25 });
    expect(weeks[2]).toEqual({ date: "2026-01-19", planned: 30, actualByGroup: null, actualTotal: null });
  });
});

describe("headcountByGroup", () => {
  it("returns planned vs current per group in order", () => {
    expect(headcountByGroup(activities, "2026-01-12", (a) => a.discipline, ["Piping", "Civil"])).toEqual([
      { key: "Piping", planned: 0, current: 0, variance: 0 },
      { key: "Civil", planned: 30, current: 25, variance: -5 },
    ]);
  });
});
