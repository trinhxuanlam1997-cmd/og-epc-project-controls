import { describe, expect, it } from "vitest";
import { runCpm, type CpmActivity, type CpmSettings } from "./cpm";
import { validateLogic, type LogicActivity } from "./logic-validation";
import { analyseDelays, baselineVariance, compareVersions, drivingPath, reconcileWithP6 } from "./schedule-review";
import type { WorkCalendar } from "./work-calendar";

const FIVE: WorkCalendar = { code: "5D", workWeek: [1, 2, 3, 4, 5], holidays: new Set() };
const la = (id: string, o: Partial<LogicActivity> = {}): LogicActivity => ({ id, type: "TASK_DEPENDENT", status: "NOT_STARTED", actualStart: null, actualFinish: null, ...o });

describe("logic validation", () => {
  it("open start / open finish / dangling start and finish", () => {
    const r = validateLogic(
      [la("M0", { type: "START_MILESTONE" }), la("A"), la("B"), la("C"), la("D"), la("M9", { type: "FINISH_MILESTONE" })],
      [
        { predecessor: "M0", successor: "A", type: "FS", lag: 0 },
        { predecessor: "A", successor: "B", type: "FF", lag: 0 }, // B start not driven
        { predecessor: "A", successor: "C", type: "SS", lag: 0 },
        { predecessor: "C", successor: "M9", type: "SS", lag: 0 }, // C finish drives nothing (and SS from finish milestone is fine here)
        { predecessor: "B", successor: "M9", type: "FS", lag: 0 },
      ],
      { excessiveLagDays: 10 },
    );
    const by = (rule: string) => r.findings.filter((f) => f.rule === rule).map((f) => f.activityId);
    expect(by("OPEN_START")).toEqual(["D"]);
    expect(by("OPEN_FINISH")).toEqual(["D"]);
    expect(by("MISSING_PREDECESSOR")).toEqual(["B"]);
    expect(by("MISSING_SUCCESSOR")).toEqual(["C"]);
    expect(r.networkValid).toBe(true);
  });

  it("circular logic, invalid relationships, lags", () => {
    const r = validateLogic(
      [la("A"), la("B"), la("S", { type: "START_MILESTONE" }), la("F", { type: "FINISH_MILESTONE" })],
      [
        { predecessor: "A", successor: "B", type: "FS", lag: 15 },
        { predecessor: "B", successor: "A", type: "FS", lag: -3 },
        { predecessor: "A", successor: "X9", type: "FS", lag: 0 },
        { predecessor: "A", successor: "S", type: "FF", lag: 0 },
        { predecessor: "F", successor: "B", type: "SS", lag: 0 },
      ],
      { excessiveLagDays: 10 },
    );
    expect(r.counts).toMatchObject({ CIRCULAR_LOGIC: 2, INVALID_RELATIONSHIP: 3, EXCESSIVE_LAG: 1, NEGATIVE_LAG: 1 });
    expect(r.networkValid).toBe(false);
  });

  it("out-of-sequence progress for FS, SS and FF", () => {
    const r = validateLogic(
      [
        la("P1"), la("S1", { status: "IN_PROGRESS", actualStart: "2026-01-05" }),
        la("P2"), la("S2", { status: "IN_PROGRESS", actualStart: "2026-01-05" }),
        la("P3", { status: "IN_PROGRESS", actualStart: "2026-01-02" }), la("S3", { status: "COMPLETED", actualStart: "2026-01-02", actualFinish: "2026-01-06" }),
        la("P4", { status: "COMPLETED", actualStart: "2026-01-01", actualFinish: "2026-01-02" }), la("S4", { status: "IN_PROGRESS", actualStart: "2026-01-05" }),
        // A start milestone is at the start of its day: an FS successor may start the same day; a
        // finish milestone is at the end of its day.
        la("M5", { type: "START_MILESTONE", status: "COMPLETED", actualStart: "2026-01-05", actualFinish: "2026-01-05" }), la("S5", { status: "IN_PROGRESS", actualStart: "2026-01-05" }),
        la("M6", { type: "FINISH_MILESTONE", status: "COMPLETED", actualStart: "2026-01-05", actualFinish: "2026-01-05" }), la("S6", { status: "IN_PROGRESS", actualStart: "2026-01-05" }),
      ],
      [
        { predecessor: "P1", successor: "S1", type: "FS", lag: 0 },
        { predecessor: "P2", successor: "S2", type: "SS", lag: 0 },
        { predecessor: "P3", successor: "S3", type: "FF", lag: 0 },
        { predecessor: "P4", successor: "S4", type: "FS", lag: 0 },
        { predecessor: "M5", successor: "S5", type: "FS", lag: 0 },
        { predecessor: "M6", successor: "S6", type: "FS", lag: 0 },
      ],
      { excessiveLagDays: 10 },
    );
    expect(r.findings.filter((f) => f.rule === "OUT_OF_SEQUENCE").map((f) => f.activityId)).toEqual(["S1", "S2", "S3", "S6"]);
  });

  it("approved exceptions are kept but not counted", () => {
    const r = validateLogic([la("A")], [], { excessiveLagDays: 10 }, [
      { rule: "OPEN_START", activityCode: "A", relatedCode: "", reason: "Project start activity by contract", approvedByName: "PM", approvedAt: "2026-01-01" },
    ]);
    expect(r.counts.OPEN_START).toBe(0);
    expect(r.counts.OPEN_FINISH).toBe(1);
    expect(r.exceptionsApplied).toBe(1);
    expect(r.findings.find((f) => f.rule === "OPEN_START")!.exception?.reason).toMatch(/contract/);
  });
});

const settings: CpmSettings = {
  dataDate: "2026-01-05", progressMode: "RETAINED_LOGIC", lagCalendar: "PREDECESSOR", totalFloatMode: "FINISH_FLOAT", criticalDefinition: "TOTAL_FLOAT",
  openEndedCritical: false, mustFinishBy: "2026-01-12", criticalThresholdDays: 0, nearCriticalThresholdDays: 10, projectCalendar: FIVE,
};
const ca = (id: string, od: number, o: Partial<CpmActivity> = {}): CpmActivity => ({ id, name: `Act ${id}`, type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE, originalDuration: od, remainingDuration: od, actualStart: null, actualFinish: null, ...o });

describe("delay analysis and driving path", () => {
  const cpm = runCpm([ca("A", 5), ca("B", 3), ca("M", 0, { type: "FINISH_MILESTONE" }), ca("C", 2)], [
    { predecessor: "A", successor: "B", type: "FS", lag: 0, lagCalendar: null },
    { predecessor: "B", successor: "M", type: "FS", lag: 0, lagCalendar: null },
  ], settings);
  if (!cpm.ok) throw new Error("cpm");

  it("traces the driving predecessors", () => {
    expect(drivingPath(cpm, "M")).toEqual(["A", "B", "M"]);
  });

  it("lists delayed activities against the baseline, negative float, critical milestones, drivers and recovery candidates", () => {
    const d = analyseDelays(cpm, [
      { activityId: "A", name: "Act A", type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE, baselineFinish: "2026-01-09", remainingDuration: 5 },
      { activityId: "B", name: "Act B", type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE, baselineFinish: "2026-01-12", remainingDuration: 3 },
      { activityId: "M", name: "Finish", type: "FINISH_MILESTONE", status: "NOT_STARTED", calendar: FIVE, baselineFinish: "2026-01-12", remainingDuration: 0 },
      { activityId: "C", name: "Act C", type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE, baselineFinish: "2026-01-09", remainingDuration: 2 },
    ]);
    // B forecast Wed 14 vs baseline Mon 12 → 2 working days late; driven by A
    expect(d.delayed.map((x) => [x.activityId, x.delayDays, x.drivingPath])).toEqual([["B", 2, ["A", "B"]], ["M", 2, ["A", "B", "M"]]]);
    expect(d.negativeFloat.map((x) => [x.activityId, x.totalFloat])).toEqual([["A", -2], ["B", -2], ["M", -2]]);
    expect(d.criticalMilestones.map((x) => x.activityId)).toEqual(["M"]);
    expect(d.drivers.map((x) => x.activityId)).toEqual(["A", "B", "M"]);
    expect(d.recoveryCandidates.map((x) => x.activityId)).toEqual(["A", "B", "C"]);
  });
});

describe("baseline vs current", () => {
  it("variances in working days", () => {
    const [v] = baselineVariance([{
      activityId: "A", name: "A", type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE,
      baselineStart: "2026-01-05", baselineFinish: "2026-01-09", currentStart: "2026-01-07", currentFinish: "2026-01-14",
      baselineTotalFloat: 5, currentTotalFloat: -2,
    }]);
    expect(v).toMatchObject({ startVariance: 2, finishVariance: 3, baselineDuration: 5, currentDuration: 6, durationVariance: 1, floatVariation: -7, isMilestone: false });
  });
});

describe("version comparison", () => {
  const act = (id: string, o: Partial<Parameters<typeof compareVersions>[0]["activities"][number]> = {}) => ({ activityId: id, name: id, status: "NOT_STARTED" as const, originalDuration: 5, remainingDuration: 5, currentStart: "2026-01-05", currentFinish: "2026-01-09", totalFloat: 0, ...o });
  it("added / deleted activities, duration / date / float changes, relationship changes", () => {
    const c = compareVersions(
      { activities: [act("A"), act("B"), act("OLD")], relationships: [{ predecessor: "A", successor: "B", type: "FS", lag: 0 }, { predecessor: "B", successor: "OLD", type: "FS", lag: 0 }] },
      { activities: [act("A", { originalDuration: 7, currentFinish: "2026-01-13", totalFloat: -2 }), act("B"), act("NEW")], relationships: [{ predecessor: "A", successor: "B", type: "SS", lag: 2 }, { predecessor: "B", successor: "NEW", type: "FS", lag: 0 }] },
    );
    expect(c.addedActivities.map((a) => a.activityId)).toEqual(["NEW"]);
    expect(c.deletedActivities.map((a) => a.activityId)).toEqual(["OLD"]);
    expect(c.durationChanges).toEqual([{ activityId: "A", name: "A", field: "Original Duration", from: 5, to: 7 }]);
    expect(c.dateChanges).toEqual([{ activityId: "A", name: "A", field: "Finish", from: "2026-01-09", to: "2026-01-13", days: 4 }]);
    expect(c.floatChanges).toEqual([{ activityId: "A", name: "A", from: 0, to: -2, change: -2 }]);
    expect(c.modifiedRelationships).toHaveLength(1);
    expect(c.addedRelationships.map((r) => r.successor)).toEqual(["NEW"]);
    expect(c.deletedRelationships.map((r) => r.successor)).toEqual(["OLD"]);
  });
});

describe("reconciliation with P6", () => {
  it("in-progress start columns may hold the actual or the remaining start", () => {
    const ip = runCpm([ca("A", 8, { status: "IN_PROGRESS", actualStart: "2025-12-29", remainingDuration: 3 })], [], { ...settings, mustFinishBy: null });
    if (!ip.ok) throw new Error("cpm");
    for (const es of ["2025-12-29", "2026-01-05"]) {
      expect(reconcileWithP6(ip, [{ activityId: "A", status: "IN_PROGRESS", earlyStart: es, earlyFinish: "2026-01-07", lateStart: null, lateFinish: null, totalFloat: null, freeFloat: null }]).allMatched).toBe(true);
    }
  });

  const cpm = runCpm([ca("A", 5), ca("B", 3)], [{ predecessor: "A", successor: "B", type: "FS", lag: 0, lagCalendar: null }], { ...settings, mustFinishBy: null });
  if (!cpm.ok) throw new Error("cpm");
  it("matches identical P6 values and lists differences", () => {
    const same = reconcileWithP6(cpm, [{ activityId: "B", status: "NOT_STARTED", earlyStart: "2026-01-12", earlyFinish: "2026-01-14", lateStart: "2026-01-12", lateFinish: "2026-01-14", totalFloat: 0, freeFloat: 0 }]);
    expect(same).toMatchObject({ compared: 1, allMatched: true });
    const diff = reconcileWithP6(cpm, [{ activityId: "B", status: "NOT_STARTED", earlyStart: "2026-01-12", earlyFinish: "2026-01-15", lateStart: null, lateFinish: null, totalFloat: -1, freeFloat: null }]);
    expect(diff.allMatched).toBe(false);
    expect(diff.differences.map((d) => d.field)).toEqual(["earlyFinish", "totalFloat"]);
    expect(diff.perField.earlyStart).toEqual({ compared: 1, matched: 1 });
  });
});
