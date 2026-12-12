import { describe, expect, it } from "vitest";
import { progressByGroup } from "./grouping";
import { makeActivity } from "./test-fixtures";

describe("progressByGroup", () => {
  const activities = [
    makeActivity({ id: "1", discipline: "Piping", budgetManhours: 100 }),
    makeActivity({ id: "2", discipline: "Piping", budgetManhours: 100, currentStart: "2026-01-06", currentFinish: "2026-01-16" }),
    makeActivity({ id: "3", discipline: "Civil", budgetManhours: 200 }),
  ];

  it("aggregates weight, share and progress per group in the requested order", () => {
    const result = progressByGroup(activities, (a) => a.discipline, "2026-01-06", ["Piping", "Civil"]);
    expect(result.map((g) => g.key)).toEqual(["Piping", "Civil"]);

    const piping = result[0]!;
    expect(piping.activityCount).toBe(2);
    expect(piping.weight).toBe(200);
    expect(piping.weightShare).toBe(50);
    expect(piping.planned).toBe(50);
    expect(piping.actual).toBe(25); // (50 + 0) / 2
    expect(piping.variance).toBe(-25);

    expect(result[1]!.actual).toBe(50);
  });

  it("appends unknown keys alphabetically", () => {
    const result = progressByGroup(activities, (a) => a.discipline, "2026-01-06");
    expect(result.map((g) => g.key)).toEqual(["Civil", "Piping"]);
  });

  it("returns an empty list for no activities", () => {
    expect(progressByGroup([], (a) => a.discipline, "2026-01-06")).toEqual([]);
  });
});
