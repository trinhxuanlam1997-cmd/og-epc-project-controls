import { describe, expect, it } from "vitest";
import { calculateActivityProgress, calculatedDurationPct, plannedPercentAt, stateFromRecord } from "./activity-progress";
import { calculateProjectProgress, type EngineInput, type ProgressReport } from "./engine";
import { comparisonDates, endOfPreviousMonth, recordAt } from "./history";
import { schedulePerformance, weightedAverage } from "./rollup";
import { buildWeights } from "./weighting";
import { approvedConfig, FIXTURE_DATA_DATE, FIXTURE_RECORDS, fixtureActivities, fixtureActivity } from "./__fixtures__/engine-fixture";

const input = (o: Partial<EngineInput> = {}): EngineInput => ({
  currentDataDate: FIXTURE_DATA_DATE,
  dataDate: FIXTURE_DATA_DATE,
  config: approvedConfig(),
  manualWeights: [],
  activities: fixtureActivities(),
  progressRecords: FIXTURE_RECORDS,
  availableDates: ["2026-03-04", FIXTURE_DATA_DATE],
  ...o,
});

function report(o: Partial<EngineInput> = {}): ProgressReport {
  const r = calculateProjectProgress(input(o));
  if (!r.ok) throw new Error(`${r.reason}: ${r.message} ${JSON.stringify(r.findings)}`);
  return r;
}
const cfg = approvedConfig();
const act = (id: string) => fixtureActivities().find((a) => a.activityId === id)!;

describe("activity progress (SAMPLE fixture, data date 2026-03-11)", () => {
  it("Activity 0 %: not started, planned 50 % (5 of 10 days), forecast from current start", () => {
    const p = calculateActivityProgress(act("A3"), FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ plannedPct: 50, actualPct: 0, variancePct: -50, remainingDuration: 10, forecastStart: "2026-03-12", forecastFinish: "2026-03-21" });
  });

  it("Activity 50 %: in progress, forecast = data date + remaining duration", () => {
    const p = calculateActivityProgress(act("A2"), FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ plannedPct: 50, actualPct: 50, variancePct: 0, physicalPct: 50, durationPct: 40, forecastFinish: "2026-03-20", finishVarianceDays: -1, isDelayed: false });
  });

  it("Activity 100 % / completed: forecast finish is the actual finish, remaining 0", () => {
    const p = calculateActivityProgress(act("A1"), FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ plannedPct: 100, actualPct: 100, remainingDuration: 0, forecastFinish: "2026-03-10", forecastSource: "ACTUAL", finishVarianceDays: -1 });
    expect(p.findings).toEqual([]);
  });

  it("Completed activity reported below 100 % is counted as reported and flagged", () => {
    const p = calculateActivityProgress({ ...act("A1"), physicalPct: 95 }, FIXTURE_DATA_DATE, cfg);
    expect(p.actualPct).toBe(95);
    expect(p.findings.map((f) => f.code)).toEqual(["COMPLETED_NOT_100"]);
  });

  it("Physical % and Duration % stay separate; Actual % follows the configured basis", () => {
    expect(calculateActivityProgress(act("A2"), FIXTURE_DATA_DATE, cfg).actualPct).toBe(50);
    expect(calculateActivityProgress(act("A2"), FIXTURE_DATA_DATE, approvedConfig({ actualProgressBasis: "DURATION" })).actualPct).toBe(40);
  });

  it("Activity without Actual Start but with progress is flagged", () => {
    const p = calculateActivityProgress({ ...act("A3"), physicalPct: 10 }, FIXTURE_DATA_DATE, cfg);
    expect(p.actualPct).toBe(10);
    expect(p.findings.map((f) => f.code)).toContain("PROGRESS_WITHOUT_ACTUAL_START");
  });

  it("Activity without Actual Start starts no earlier than the data date", () => {
    const late = { ...act("A3"), currentStart: "2026-03-05" };
    expect(calculateActivityProgress(late, FIXTURE_DATA_DATE, cfg)).toMatchObject({ forecastStart: "2026-03-11", forecastFinish: "2026-03-20" });
  });

  it("Delayed activity: forecast finish after the planned finish", () => {
    const p = calculateActivityProgress(act("A3"), FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ finishVarianceDays: 5, isDelayed: true });
  });

  it("Remaining duration 0 on an unfinished activity: forecast = data date, flagged", () => {
    const p = calculateActivityProgress({ ...act("A2"), remainingDuration: 0 }, FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ remainingDuration: 0, forecastFinish: FIXTURE_DATA_DATE });
    expect(p.findings.map((f) => f.code)).toContain("ZERO_REMAINING_NOT_COMPLETE");
  });

  it("Missing remaining duration → forecast unavailable", () => {
    const p = calculateActivityProgress({ ...act("A2"), remainingDuration: null }, FIXTURE_DATA_DATE, cfg);
    expect(p).toMatchObject({ forecastFinish: null, forecastSource: "UNAVAILABLE" });
  });

  it("Missing planned dates → planned % not available (error, not assumed)", () => {
    const p = calculateActivityProgress({ ...act("A2"), baselineStart: null, baselineFinish: null }, FIXTURE_DATA_DATE, cfg);
    expect(p.plannedPct).toBeNull();
    expect(p.findings[0]).toMatchObject({ severity: "ERROR", code: "MISSING_PLANNED_DATES" });
    // Same activity with the BL columns as configured source.
    expect(calculateActivityProgress({ ...act("A2"), baselineStart: null, baselineFinish: null }, FIXTURE_DATA_DATE, approvedConfig({ plannedDatesSource: "ACTIVITY_BL_DATES" })).plannedPct).toBe(50);
  });

  it("Planned % over working days differs from calendar days", () => {
    // Mon 2026-03-02 → Mon 2026-03-16 is 10 working days (Mon–Fri) and 14 calendar days; at Sat 03-07: 5 working days elapsed.
    const cal = { workWeek: [1, 2, 3, 4, 5], holidays: [] };
    expect(plannedPercentAt("2026-03-02", "2026-03-16", "2026-03-07", "LINEAR_WORKING_DAYS", cal)).toBe(50);
    expect(plannedPercentAt("2026-03-02", "2026-03-16", "2026-03-07", "LINEAR_CALENDAR_DAYS", cal)).toBeCloseTo(35.714, 3);
    expect(plannedPercentAt("2026-03-02", "2026-03-16", "2026-03-01", "LINEAR_WORKING_DAYS", cal)).toBe(0);
    expect(plannedPercentAt("2026-03-02", "2026-03-16", "2026-03-16", "LINEAR_WORKING_DAYS", cal)).toBe(100);
  });

  it("Duration % of history records is calculated from durations", () => {
    expect(calculatedDurationPct(20, 16, "IN_PROGRESS")).toBe(20);
    expect(calculatedDurationPct(20, 0, "COMPLETED")).toBe(100);
    expect(stateFromRecord(act("A2"), undefined)).toMatchObject({ status: "NOT_STARTED", physicalPct: 0 });
  });
});

describe("weighting", () => {
  it("budgeted manhours: effective weights are fractions of the project; milestones excluded", () => {
    const w = buildWeights(fixtureActivities(), cfg);
    expect(w.valid).toBe(true);
    expect([...w.weights.entries()]).toEqual([["a1", 0.1], ["a2", 0.3], ["a3", 0.6]]);
    expect(w.excludedActivities).toBe(1);
  });

  it("Missing weight: activity without budgeted manhours blocks the calculation", () => {
    const acts = fixtureActivities().map((a) => (a.activityId === "A3" ? { ...a, budgetedManhours: 0 } : a));
    const r = calculateProjectProgress(input({ activities: acts }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("INVALID_WEIGHTING");
    expect(r.findings).toContainEqual(expect.objectContaining({ code: "MISSING_WEIGHT", activityId: "A3" }));
  });

  it("Missing weight: manual activity weight not entered", () => {
    const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "MANUAL" }), [
      { level: "ACTIVITY", refKey: "a1", weight: 40 },
      { level: "ACTIVITY", refKey: "a2", weight: 60 },
    ]);
    expect(w.valid).toBe(false);
    expect(w.findings.map((f) => `${f.code}:${f.activityId ?? ""}`)).toEqual(["MISSING_WEIGHT:A3"]);
  });

  it("Invalid weight: negative, above 100 or not a number", () => {
    for (const bad of [-5, 150, Number.NaN]) {
      const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "MANUAL" }), [
        { level: "ACTIVITY", refKey: "a1", weight: bad },
        { level: "ACTIVITY", refKey: "a2", weight: 50 },
        { level: "ACTIVITY", refKey: "a3", weight: 50 },
      ]);
      expect(w.findings.map((f) => f.code), String(bad)).toContain("INVALID_WEIGHT");
      expect(w.valid).toBe(false);
    }
  });

  it("Child activity weights must total 100 % within the configured scope", () => {
    const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "MANUAL" }), [
      { level: "ACTIVITY", refKey: "a1", weight: 20 },
      { level: "ACTIVITY", refKey: "a2", weight: 30 },
      { level: "ACTIVITY", refKey: "a3", weight: 40 },
    ]);
    expect(w.findings.map((f) => f.code)).toEqual(["WEIGHT_SUM_NOT_100"]);
    const perGroup = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "MANUAL", groupDimension: "PHASE", groupWeightMethod: "MANUAL" }), [
      { level: "PHASE", refKey: "ENGINEERING", weight: 40 },
      { level: "PHASE", refKey: "CONSTRUCTION", weight: 60 },
      { level: "ACTIVITY", refKey: "a1", weight: 25 },
      { level: "ACTIVITY", refKey: "a2", weight: 75 },
      { level: "ACTIVITY", refKey: "a3", weight: 100 },
    ]);
    expect(perGroup.valid).toBe(true);
    expect(perGroup.weights.get("a1")).toBeCloseTo(0.1);
    expect(perGroup.weights.get("a2")).toBeCloseTo(0.3);
    expect(perGroup.weights.get("a3")).toBeCloseTo(0.6);
  });

  it("Manual group (WBS / discipline / area / system / phase) weights must total 100 %", () => {
    const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "EQUAL", groupDimension: "DISCIPLINE", groupWeightMethod: "MANUAL" }), [
      { level: "DISCIPLINE", refKey: "d-eng", weight: 50 },
      { level: "DISCIPLINE", refKey: "d-pip", weight: 40 },
    ]);
    expect(w.findings.map((f) => f.code)).toEqual(["WEIGHT_SUM_NOT_100"]);
  });

  it("A group without an entered weight is a missing weight", () => {
    const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "EQUAL", groupDimension: "WBS", groupWbsLevel: 1, groupWeightMethod: "MANUAL" }), [
      { level: "WBS", refKey: "wbs-e", weight: 100 },
    ]);
    expect(w.findings).toContainEqual(expect.objectContaining({ code: "MISSING_WEIGHT", groupKey: "wbs-c" }));
  });

  it("Activities without the grouping attribute cannot receive a manual group weight", () => {
    const w = buildWeights(fixtureActivities(), approvedConfig({ activityWeightMethod: "EQUAL", groupDimension: "AREA", groupWeightMethod: "MANUAL" }), []);
    expect(w.findings.filter((f) => f.code === "MISSING_GROUP")).toHaveLength(3);
  });
});

describe("overall progress, phases and performance", () => {
  it("Overall = Σ(weight × %) / Σ weight for actual and planned", () => {
    const r = report();
    // Actual  = (100×100 + 300×50 + 600×0) / 1000 = 25
    // Planned = (100×100 + 300×50 + 600×50) / 1000 = 55
    expect(r.overall.actualPct).toBeCloseTo(25, 10);
    expect(r.overall.plannedPct).toBeCloseTo(55, 10);
    expect(r.overall.scheduleVariance).toBeCloseTo(-30, 10);
    expect(r.overall.ppi).toBeCloseTo(25 / 55, 10);
  });

  it("Phase progress is separated (Engineering 62.5 / 62.5, Construction 0 / 50)", () => {
    const r = report();
    const eng = r.phases.find((p) => p.key === "ENGINEERING")!;
    const con = r.phases.find((p) => p.key === "CONSTRUCTION")!;
    expect(eng).toMatchObject({ actualPct: 62.5, plannedPct: 62.5, scheduleVariance: 0, ppi: 1, weight: 0.4 });
    expect(con).toMatchObject({ actualPct: 0, plannedPct: 50, scheduleVariance: -50, ppi: 0, weight: 0.6 });
    expect(r.phases.map((p) => p.key)).toEqual(["ENGINEERING", "PROCUREMENT", "CONSTRUCTION", "PRE_COMMISSIONING", "COMMISSIONING"]);
    // Phases without weighted activities have no progress (not zero).
    expect(r.phases.find((p) => p.key === "PROCUREMENT")).toMatchObject({ actualPct: null, ppiStatus: "NOT_AVAILABLE" });
  });

  it("Manual phase weights change the overall result (40 / 60, equal activities)", () => {
    const r = report({
      config: approvedConfig({ activityWeightMethod: "EQUAL", groupDimension: "PHASE", groupWeightMethod: "MANUAL" }),
      manualWeights: [
        { level: "PHASE", refKey: "ENGINEERING", weight: 40 },
        { level: "PHASE", refKey: "CONSTRUCTION", weight: 60 },
      ],
    });
    // A1, A2 = 20 % each, A3 = 60 % → actual 0.2×100 + 0.2×50 = 30; planned 20 + 10 + 30 = 60
    expect(r.overall.actualPct).toBeCloseTo(30, 10);
    expect(r.overall.plannedPct).toBeCloseTo(60, 10);
  });

  it("Duration basis gives a different overall result than physical", () => {
    // (100×100 + 300×40) / 1000 = 22
    expect(report({ config: approvedConfig({ actualProgressBasis: "DURATION" }) }).overall.actualPct).toBeCloseTo(22, 10);
  });

  it("PPI when Planned Progress is 0", () => {
    expect(schedulePerformance(0, 0)).toMatchObject({ ppi: null, ppiStatus: "NOTHING_PLANNED", scheduleVariance: 0 });
    expect(schedulePerformance(0, 5)).toMatchObject({ ppi: null, ppiStatus: "PROGRESS_BEFORE_PLAN", scheduleVariance: 5 });
    expect(schedulePerformance(null, 5)).toMatchObject({ ppi: null, ppiStatus: "NOT_AVAILABLE" });
    const early = report({ dataDate: "2026-02-20", currentDataDate: FIXTURE_DATA_DATE, availableDates: [] });
    expect(early.overall).toMatchObject({ plannedPct: 0, actualPct: 0, ppi: null, ppiStatus: "NOTHING_PLANNED" });
  });

  it("weighted average ignores zero weights, rejects invalid weights and reports missing values", () => {
    expect(weightedAverage([{ weight: 1, value: 50 }, { weight: 0, value: null }])).toEqual({ value: 50, totalWeight: 1, missing: 0 });
    expect(weightedAverage([{ weight: 1, value: 50 }, { weight: 1, value: null }]).value).toBeNull();
    expect(() => weightedAverage([{ weight: -1, value: 1 }])).toThrow();
  });

  it("counts delayed and behind-plan activities", () => {
    expect(report().counts).toMatchObject({ activities: 4, weighted: 3, completed: 1, inProgress: 1, notStarted: 2, delayed: 1, behindPlan: 1 });
  });
});

describe("time analysis", () => {
  it("project baseline / current / remaining duration and forecast completion", () => {
    expect(report().overall.time).toEqual({
      baselineStart: "2026-03-01",
      baselineFinish: "2026-03-31",
      baselineDurationDays: 31,
      currentStart: "2026-03-01",
      forecastFinish: "2026-03-31",
      currentDurationDays: 31,
      remainingDurationDays: 20,
      finishVarianceDays: 0,
      missingForecast: 0,
      isComplete: false,
    });
  });

  it("phase forecast completion and variance (Construction 5 days late)", () => {
    expect(report().phases.find((p) => p.key === "CONSTRUCTION")!.time).toMatchObject({ baselineFinish: "2026-03-16", forecastFinish: "2026-03-21", finishVarianceDays: 5, remainingDurationDays: 10 });
  });
});

describe("reporting date and history", () => {
  it("an earlier data date uses the progress recorded at that date", () => {
    const r = report({ dataDate: "2026-03-04" });
    // Actual (100×60 + 300×20)/1000 = 12 ; Planned A1 3/10 = 30 %, A2 3/20 = 15 % → (3000 + 4500)/1000 = 7.5
    expect(r.overall.actualPct).toBeCloseTo(12, 10);
    expect(r.overall.plannedPct).toBeCloseTo(7.5, 10);
    expect(r.isLatestDataDate).toBe(false);
  });

  it("current week vs previous week", () => {
    const w = report().comparisons.previousWeek!;
    expect(w.from.date).toBe("2026-03-04");
    expect(w.actualGain).toBeCloseTo(13, 10);
    expect(w.plannedGain).toBeCloseTo(47.5, 10);
    expect(w.periodVariance).toBeCloseTo(-34.5, 10);
  });

  it("current month vs previous month (none before March) and vs baseline", () => {
    const r = report();
    expect(r.comparisons.previousMonth).toBeNull();
    expect(r.comparisons.baseline).toMatchObject({ scheduleVariance: expect.closeTo(-30, 10) });
    const april = comparisonDates(["2026-02-27", "2026-03-27", "2026-04-03"], "2026-04-10");
    expect(april).toEqual({ previousWeek: "2026-04-03", previousMonth: "2026-03-27" });
    expect(endOfPreviousMonth("2026-03-11")).toBe("2026-02-28");
  });

  it("history series covers every available date up to the selected one", () => {
    expect(report().history.map((h) => h.date)).toEqual(["2026-03-04", "2026-03-11"]);
  });

  it("recordAt returns the latest record on or before the date", () => {
    const list = [{ ...FIXTURE_RECORDS[0]!, dataDate: "2026-03-04" }, { ...FIXTURE_RECORDS[0]!, dataDate: "2026-03-11", physicalPct: 100 }];
    expect(recordAt(list, "2026-03-03")).toBeUndefined();
    expect(recordAt(list, "2026-03-08")?.physicalPct).toBe(60);
    expect(recordAt(list, "2026-03-11")?.physicalPct).toBe(100);
  });
});

describe("refusals (no assumptions)", () => {
  it("no approved configuration → no calculation", () => {
    expect(calculateProjectProgress(input({ config: null }))).toMatchObject({ ok: false, reason: "NO_APPROVED_CONFIG" });
    expect(calculateProjectProgress(input({ config: approvedConfig({ status: "DRAFT" }) }))).toMatchObject({ ok: false, reason: "NO_APPROVED_CONFIG" });
  });

  it("data date after the latest update → refused", () => {
    expect(calculateProjectProgress(input({ dataDate: "2026-03-18" }))).toMatchObject({ ok: false, reason: "DATA_DATE_AFTER_LATEST" });
  });

  it("project without activities → refused", () => {
    expect(calculateProjectProgress(input({ activities: [] }))).toMatchObject({ ok: false, reason: "NO_ACTIVITIES" });
  });

  it("missing planned dates make planned progress unavailable instead of guessing", () => {
    const acts = fixtureActivities().map((a) => (a.activityId === "A3" ? fixtureActivity({ ...a, baselineStart: null, baselineFinish: null }) : a));
    const r = report({ activities: acts });
    expect(r.overall.plannedPct).toBeNull();
    expect(r.overall.missingPlanned).toBe(1);
    expect(r.overall.actualPct).toBeCloseTo(25, 10);
  });
});
