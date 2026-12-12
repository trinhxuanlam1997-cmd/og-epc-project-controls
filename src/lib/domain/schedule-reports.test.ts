import { describe, expect, it } from "vitest";
import { evaluateMilestone, selectCriticalActivities, type CriticalCandidate } from "./schedule-reports";

const a = (activityId: string, o: Partial<CriticalCandidate> = {}): CriticalCandidate => ({
  activityId, status: "NOT_STARTED", totalFloat: 10, criticalFlagP6: false, earlyStart: "2026-12-01", currentStart: "2026-12-01", ...o,
});

describe("selectCriticalActivities", () => {
  it("selects negative, zero and threshold float plus P6 flags; excludes completed", () => {
    const result = selectCriticalActivities(
      [
        a("A", { totalFloat: -5 }),
        a("B", { totalFloat: 0 }),
        a("C", { totalFloat: 3 }),
        a("D", { totalFloat: 20, criticalFlagP6: true }),
        a("E", { totalFloat: -10, status: "COMPLETED" }),
        a("F", { totalFloat: 30 }),
        a("G", { totalFloat: null }),
      ],
      5,
    );
    expect(result.map((x) => [x.activityId, x.reasons])).toEqual([
      ["A", ["NEGATIVE_FLOAT"]],
      ["B", ["ZERO_FLOAT"]],
      ["C", ["FLOAT_AT_THRESHOLD"]],
      ["D", ["P6_CRITICAL_FLAG"]],
    ]);
  });

  it("orders equal float by start date", () => {
    const r = selectCriticalActivities([a("X", { totalFloat: -1, earlyStart: "2026-12-20" }), a("Y", { totalFloat: -1, earlyStart: "2026-12-05" })]);
    expect(r.map((x) => x.activityId)).toEqual(["Y", "X"]);
  });

  it("uses a zero threshold by default", () => {
    expect(selectCriticalActivities([a("C", { totalFloat: 3 })])).toEqual([]);
  });
});

describe("evaluateMilestone", () => {
  const base = { baselineDate: "2026-11-03", scheduledDate: null, forecastDate: null, actualDate: null };
  it("achieved on time or late", () => {
    expect(evaluateMilestone({ ...base, actualDate: "2026-11-01" }, "2026-12-10")).toEqual({ status: "ACHIEVED", comparisonDate: "2026-11-01", varianceDays: -2 });
    expect(evaluateMilestone({ ...base, actualDate: "2026-11-10" }, "2026-12-10").status).toBe("ACHIEVED_LATE");
  });
  it("forecast delayed / on track (sample M-001: baseline 03-Nov, forecast 30-Dec)", () => {
    expect(evaluateMilestone({ ...base, forecastDate: "2026-12-30" }, "2026-12-10")).toEqual({ status: "DELAYED", comparisonDate: "2026-12-30", varianceDays: 57 });
    expect(evaluateMilestone({ ...base, baselineDate: "2027-01-10", scheduledDate: "2027-01-05" }, "2026-12-10")).toMatchObject({ status: "ON_TRACK", varianceDays: -5 });
  });
  it("overdue when the forecast is before the data date without actual", () => {
    expect(evaluateMilestone({ ...base, forecastDate: "2026-12-01" }, "2026-12-10").status).toBe("OVERDUE");
  });
  it("no forecast", () => {
    expect(evaluateMilestone(base, "2026-12-10")).toEqual({ status: "NO_FORECAST", comparisonDate: null, varianceDays: null });
  });
});
