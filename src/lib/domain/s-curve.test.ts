import { describe, expect, it } from "vitest";
import { buildSCurve, cumulativeProgressAt } from "./s-curve";
import { plannedPercentAt } from "./activity-snapshot";
import { makeActivity } from "./test-fixtures";

const activities = [
  makeActivity({ id: "A", budgetManhours: 100, plannedStart: "2026-01-01", plannedFinish: "2026-01-11", currentStart: "2026-01-01", currentFinish: "2026-01-21" }),
  makeActivity({ id: "B", budgetManhours: 300, plannedStart: "2026-01-11", plannedFinish: "2026-01-21", currentStart: "2026-01-11", currentFinish: "2026-01-21" }),
];

describe("S-curve", () => {
  it("computes weighted cumulative progress", () => {
    // A planned 100%, B planned 0% on 2026-01-11 → 100*100/400 = 25
    expect(cumulativeProgressAt(activities, "2026-01-11", plannedPercentAt)).toBe(25);
  });

  it("splits actual and forecast at the reporting date", () => {
    const curve = buildSCurve(activities, ["2026-01-01", "2026-01-11", "2026-01-21"], "2026-01-11");
    expect(curve).toHaveLength(3);
    expect(curve[0]).toEqual({ date: "2026-01-01", planned: 0, actual: 0, forecast: null });
    // On 2026-01-11: A current 50% → 50*100/400 = 12.5
    expect(curve[1]).toEqual({ date: "2026-01-11", planned: 25, actual: 12.5, forecast: 12.5 });
    expect(curve[2]).toEqual({ date: "2026-01-21", planned: 100, actual: null, forecast: 100 });
  });

  it("produces a non-decreasing planned curve", () => {
    const curve = buildSCurve(activities, ["2026-01-01", "2026-01-06", "2026-01-11", "2026-01-16", "2026-01-21"], "2026-01-11");
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]!.planned).toBeGreaterThanOrEqual(curve[i - 1]!.planned);
    }
  });
});
