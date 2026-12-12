import { describe, expect, it } from "vitest";
import { productivityTrend, quantityMetrics } from "./quantities";
import { activityReadiness, constraintScheduleCriticality, constraintTiming, manpowerShortage, totalsByGroup, trackRecovery } from "./registers";

const MON_FRI = [1, 2, 3, 4, 5];

describe("quantity productivity (2026-01-05 is a Monday)", () => {
  const item = { plannedQuantity: 1000, normManhoursPerUnit: 2.5, plannedStart: "2026-01-05", plannedFinish: "2026-01-30", workWeek: MON_FRI };
  const records = [
    { date: "2026-01-05", quantity: 40, manhours: 120 },
    { date: "2026-01-06", quantity: 50, manhours: 120 },
    { date: "2026-01-07", quantity: 60, manhours: 120 },
    { date: "2026-01-20", quantity: 99, manhours: 99 }, // after the data date: ignored
  ];

  it("cumulative, remaining, % complete and productivity", () => {
    const m = quantityMetrics(item, records, "2026-01-09", 5);
    expect(m).toMatchObject({ cumulativeQuantity: 150, remainingQuantity: 850, percentComplete: 15, lastQuantity: 60, lastDate: "2026-01-07", actualManhours: 360, earnedManhours: 375 });
    expect(m.productivityRate).toBeCloseTo(150 / 360, 10);
    expect(m.manhoursPerUnit).toBeCloseTo(2.4, 10);
    expect(m.productivityFactor).toBeCloseTo(375 / 360, 10);
    expect(m.plannedDailyRate).toBe(50); // 1000 / 20 working days
  });

  it("forecast completion from the recent average in working days", () => {
    // Window Mon 05 – Fri 09 (5 working days): 150 units → 30 / day; 850 / 30 = 28.33 → 29 working days from Mon 12 Jan → Thu 19 Feb.
    const m = quantityMetrics(item, records, "2026-01-09", 5);
    expect(m.averageDailyRate).toBe(30);
    expect(m.forecastCompletion).toBe("2026-02-19");
  });

  it("no forecast without recent progress, completion date when complete", () => {
    expect(quantityMetrics(item, records, "2026-01-19", 5)).toMatchObject({ forecastCompletion: null, forecastNote: "NO_RECENT_PROGRESS", averageDailyRate: null });
    const done = quantityMetrics({ ...item, plannedQuantity: 150 }, records, "2026-01-09", 5);
    expect(done).toMatchObject({ remainingQuantity: 0, percentComplete: 100, forecastNote: "COMPLETE", forecastCompletion: "2026-01-07" });
  });

  it("records without manhours or norm give no productivity factor", () => {
    const m = quantityMetrics({ ...item, normManhoursPerUnit: null }, [{ date: "2026-01-05", quantity: 10, manhours: null }], "2026-01-09");
    expect(m).toMatchObject({ actualManhours: null, productivityRate: null, productivityFactor: null, earnedManhours: null });
  });

  it("productivity trend = earned ÷ actual manhours per date", () => {
    const t = productivityTrend([
      { date: "2026-01-05", quantity: 40, manhours: 100, norm: 2.5 },
      { date: "2026-01-05", quantity: 10, manhours: 20, norm: 2 },
      { date: "2026-01-06", quantity: 5, manhours: null, norm: 2.5 },
    ]);
    expect(t).toEqual([{ date: "2026-01-05", earnedManhours: 120, actualManhours: 120, productivityFactor: 1 }]);
  });
});

describe("workfront readiness", () => {
  it("ready only when every applicable condition is ready", () => {
    const all = ["IFC_DRAWING", "MATERIAL", "WORK_PERMIT", "SCAFFOLDING", "EQUIPMENT", "HSE_CLEARANCE", "ACCESS", "INTERFACE"] as const;
    const ready = activityReadiness(all.map((c) => ({ condition: c, status: c === "SCAFFOLDING" ? ("NOT_APPLICABLE" as const) : ("READY" as const) })));
    expect(ready).toMatchObject({ status: "READY", applicable: 7, ready: 7, blocking: [], percentReady: 100 });
    const notReady = activityReadiness(all.map((c) => ({ condition: c, status: c === "WORK_PERMIT" ? ("NOT_READY" as const) : ("READY" as const) })));
    expect(notReady).toMatchObject({ status: "NOT_READY", blocking: ["WORK_PERMIT"], percentReady: 87.5 });
  });
  it("missing assessments are blocking, not assumed ready", () => {
    expect(activityReadiness([{ condition: "IFC_DRAWING", status: "READY" }])).toMatchObject({ status: "NOT_READY", ready: 1, applicable: 8 });
    expect(activityReadiness([])).toMatchObject({ status: "NOT_ASSESSED", percentReady: null });
  });
});

describe("manpower", () => {
  it("shortage against required, else planned", () => {
    expect(manpowerShortage({ planned: 50, actual: 40, required: null, overtimeHours: null })).toBe(10);
    expect(manpowerShortage({ planned: 50, actual: 40, required: 60, overtimeHours: null })).toBe(20);
    expect(manpowerShortage({ planned: 50, actual: 55, required: null, overtimeHours: null })).toBe(0);
    expect(manpowerShortage({ planned: 50, actual: null, required: 60, overtimeHours: null })).toBeNull();
  });
  it("totals by discipline / contractor", () => {
    const rows = [
      { d: "PIP", planned: 50, actual: 40, required: null, overtimeHours: 10 },
      { d: "PIP", planned: 20, actual: 25, required: null, overtimeHours: 0 },
      { d: "ELE", planned: 10, actual: 5, required: 12, overtimeHours: 2 },
    ];
    expect(totalsByGroup(rows, (r) => ({ key: r.d, label: r.d }))).toEqual([
      { key: "PIP", label: "PIP", planned: 70, actual: 65, required: 70, shortage: 10, overtimeHours: 10 },
      { key: "ELE", label: "ELE", planned: 10, actual: 5, required: 12, shortage: 7, overtimeHours: 2 },
    ]);
  });
});

describe("constraints", () => {
  it("schedule criticality from the smallest float of impacted activities", () => {
    expect(constraintScheduleCriticality([12, -3, 4], 0, 10)).toEqual({ criticality: "CRITICAL", minFloat: -3 });
    expect(constraintScheduleCriticality([12, 8], 0, 10)).toEqual({ criticality: "NEAR_CRITICAL", minFloat: 8 });
    expect(constraintScheduleCriticality([25], 0, 10)).toEqual({ criticality: "NON_CRITICAL", minFloat: 25 });
    expect(constraintScheduleCriticality([null], 0, 10)).toEqual({ criticality: "UNKNOWN", minFloat: null });
  });
  it("overdue, late target and ageing", () => {
    const t = constraintTiming({ status: "OPEN", identifiedDate: "2026-01-01", requiredDate: "2026-01-10", targetClearanceDate: "2026-01-15", actualClearanceDate: null }, "2026-01-12");
    expect(t).toEqual({ open: true, overdue: true, targetLate: true, ageDays: 11, daysToRequired: -2 });
    const closed = constraintTiming({ status: "CLOSED", identifiedDate: "2026-01-01", requiredDate: "2026-01-10", targetClearanceDate: null, actualClearanceDate: "2026-01-05" }, "2026-01-12");
    expect(closed).toMatchObject({ open: false, overdue: false, ageDays: 4 });
  });
});

describe("recovery tracking", () => {
  it("recovery days, gap to the revised finish and on-track flag", () => {
    expect(trackRecovery({ status: "IN_PROGRESS", originalFinish: "2026-03-31", revisedFinish: "2026-03-20", dueDate: "2026-03-01", currentForecastFinish: "2026-03-25" }, "2026-03-05")).toEqual({
      plannedRecoveryDays: 11, gapToRevisedDays: 5, onTrack: false, overdue: true,
    });
    expect(trackRecovery({ status: "APPROVED", originalFinish: "2026-03-31", revisedFinish: "2026-03-20", dueDate: null, currentForecastFinish: "2026-03-18" }, "2026-03-05")).toMatchObject({ onTrack: true, overdue: false });
    expect(trackRecovery({ status: "PROPOSED", originalFinish: "2026-03-31", revisedFinish: "2026-03-20", dueDate: null, currentForecastFinish: null }, "2026-03-05").onTrack).toBeNull();
  });
});
