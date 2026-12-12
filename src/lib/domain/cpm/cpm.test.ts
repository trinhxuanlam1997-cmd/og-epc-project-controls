/**
 * CPM test cases. Calendar 5D = Mon–Fri; 2026-01-05 is a Monday. Expected values are worked out by
 * hand with the P6 conventions documented in cpm.ts (start = beginning of the day, finish = end).
 */
import { describe, expect, it } from "vitest";
import { runCpm, type CpmActivity, type CpmRelationship, type CpmSettings } from "./cpm";
import type { WorkCalendar } from "./work-calendar";

const FIVE: WorkCalendar = { code: "5D", workWeek: [1, 2, 3, 4, 5], holidays: new Set() };
const SEVEN: WorkCalendar = { code: "7D", workWeek: [0, 1, 2, 3, 4, 5, 6], holidays: new Set() };
const FIVE_HOL: WorkCalendar = { code: "5DH", workWeek: [1, 2, 3, 4, 5], holidays: new Set(["2026-01-07"]) };

const act = (id: string, od: number, o: Partial<CpmActivity> = {}): CpmActivity => ({
  id, name: id, type: "TASK_DEPENDENT", status: "NOT_STARTED", calendar: FIVE, originalDuration: od, remainingDuration: od, actualStart: null, actualFinish: null, ...o,
});
const rel = (p: string, s: string, type: CpmRelationship["type"] = "FS", lag = 0, lagCalendar: WorkCalendar | null = null): CpmRelationship => ({ predecessor: p, successor: s, type, lag, lagCalendar });
const settings = (o: Partial<CpmSettings> = {}): CpmSettings => ({
  dataDate: "2026-01-05", progressMode: "RETAINED_LOGIC", lagCalendar: "PREDECESSOR", totalFloatMode: "FINISH_FLOAT", criticalDefinition: "TOTAL_FLOAT",
  openEndedCritical: false, mustFinishBy: null, criticalThresholdDays: 0, nearCriticalThresholdDays: 10, projectCalendar: FIVE, ...o,
});
function run(acts: CpmActivity[], rels: CpmRelationship[], s: Partial<CpmSettings> = {}) {
  const r = runCpm(acts, rels, settings(s));
  if (!r.ok) throw new Error(r.message);
  return r;
}
const dates = (r: ReturnType<typeof run>, id: string) => {
  const a = r.activities.get(id)!;
  return [a.earlyStart, a.earlyFinish, a.lateStart, a.lateFinish, a.totalFloat];
};

describe("relationship types and lags", () => {
  it("FS 0: B starts the working day after A finishes", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B")]);
    expect(dates(r, "A")).toEqual(["2026-01-05", "2026-01-09", "2026-01-05", "2026-01-09", 0]);
    expect(dates(r, "B")).toEqual(["2026-01-12", "2026-01-14", "2026-01-12", "2026-01-14", 0]);
    expect(r.projectEarlyFinish).toBe("2026-01-14");
  });

  it("FS +2 (positive lag): Mon, Tue are lag → B starts Wednesday", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B", "FS", 2)]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-14", "2026-01-16"]);
  });

  it("FS −2 (lead): B starts Thursday before A finishes on Friday", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B", "FS", -2)]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-08", "2026-01-12"]);
  });

  it("SS +2: B starts two working days after A starts", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B", "SS", 2)]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-07", "2026-01-09"]);
  });

  it("FF +1: B finishes one working day after A (Mon 12) and starts 3 days earlier", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B", "FF", 1)]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-08", "2026-01-12"]);
    expect(r.activities.get("B")!.drivers).toEqual([{ from: "A", type: "FF", lag: 1 }]);
  });

  it("SF 0: B must finish after A starts; the data date drives B", () => {
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B", "SF")]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-05", "2026-01-07"]);
    expect(r.activities.get("B")!.drivers.map((d) => d.from)).toContain("DATA_DATE");
  });

  it("multiple predecessors: the latest constraint drives; multiple successors share the predecessor", () => {
    const r = run([act("A", 5), act("D", 8), act("C", 2), act("E", 1)], [rel("A", "C"), rel("D", "C"), rel("A", "E")]);
    // D finishes Wed 14 → C starts Thu 15; A finishes Fri 9 → free float to C = Mon 12, Tue 13, Wed 14 = 3; E follows A directly.
    expect(dates(r, "C").slice(0, 2)).toEqual(["2026-01-15", "2026-01-16"]);
    expect(r.activities.get("C")!.drivers).toEqual([{ from: "D", type: "FS", lag: 0 }]);
    expect(r.relationships.find((x) => x.predecessor === "A" && x.successor === "C")).toMatchObject({ freeFloat: 3, driving: false });
    expect(r.activities.get("A")!.freeFloat).toBe(0); // A → E is tight
    expect(r.longestPath).toEqual(["D", "C"]);
  });
});

describe("calendars", () => {
  it("holidays are skipped (Wed 7 Jan non-working)", () => {
    const r = run([act("A", 5, { calendar: FIVE_HOL })], []);
    expect(dates(r, "A").slice(0, 2)).toEqual(["2026-01-05", "2026-01-12"]);
  });

  it("different activity calendars: 7-day predecessor, 5-day successor", () => {
    // A 7D starts Fri 9: Fri, Sat, Sun → finishes Sun 11; B (5D) starts Mon 12.
    const r = run([act("A", 3, { calendar: SEVEN }), act("B", 2)], [rel("A", "B")], { dataDate: "2026-01-09" });
    expect(dates(r, "A").slice(0, 2)).toEqual(["2026-01-09", "2026-01-11"]);
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-12", "2026-01-13"]);
  });

  it("lag calendar option: predecessor (5D) vs successor (7D) vs 24-hour vs relationship lag calendar", () => {
    const acts = [act("A", 5), act("B", 2, { calendar: SEVEN })];
    // A finishes Fri 9. Lag 1 on 5D → Mon 12 is lag → B starts Tue 13. On 7D / 24h → Sat 10 is lag → Sun 11.
    expect(dates(run(acts, [rel("A", "B", "FS", 1)], { lagCalendar: "PREDECESSOR" }), "B")[0]).toBe("2026-01-13");
    expect(dates(run(acts, [rel("A", "B", "FS", 1)], { lagCalendar: "SUCCESSOR" }), "B")[0]).toBe("2026-01-11");
    expect(dates(run(acts, [rel("A", "B", "FS", 1)], { lagCalendar: "TWENTY_FOUR_HOUR" }), "B")[0]).toBe("2026-01-11");
    expect(dates(run(acts, [rel("A", "B", "FS", 1, SEVEN)], { lagCalendar: "PREDECESSOR" }), "B")[0]).toBe("2026-01-11");
  });

  it("total float is counted in working days, not calendar days", () => {
    // C (2d) in parallel with A → B; project finishes Wed 14. C finishes Tue 6 → float Wed 7 … Wed 14 = 6 working days (8 calendar days).
    const r = run([act("A", 5), act("B", 3), act("C", 2)], [rel("A", "B")]);
    expect(r.activities.get("C")!.totalFloat).toBe(6);
    expect(r.activities.get("C")!.lateFinish).toBe("2026-01-14");
  });

  it("fractional durations are rounded and reported as not equivalent to P6", () => {
    const r = run([act("A", 2.5)], []);
    expect(r.warnings.map((w) => w.code)).toContain("ROUNDED");
    expect(r.unsupported.join(" ")).toMatch(/Fractional/);
  });
});

describe("actual progress", () => {
  it("completed activity keeps its actual dates; the successor cannot start before the data date", () => {
    const r = run([act("A", 5, { status: "COMPLETED", actualStart: "2026-01-05", actualFinish: "2026-01-07", remainingDuration: 0 }), act("B", 3)], [rel("A", "B")], { dataDate: "2026-01-12" });
    expect(r.activities.get("A")).toMatchObject({ scheduled: false, earlyStart: "2026-01-05", earlyFinish: "2026-01-07", totalFloat: null });
    expect(dates(r, "B").slice(0, 2)).toEqual(["2026-01-12", "2026-01-14"]);
    expect(r.activities.get("B")!.drivers.map((d) => d.from)).toEqual(["DATA_DATE"]);
  });

  it("in-progress activity: remaining duration starts at the data date", () => {
    const r = run([act("A", 8, { status: "IN_PROGRESS", actualStart: "2026-01-05", remainingDuration: 3 })], [], { dataDate: "2026-01-12" });
    expect(r.activities.get("A")).toMatchObject({ earlyStart: "2026-01-05", remainingStart: "2026-01-12", earlyFinish: "2026-01-14" });
  });

  it("out-of-sequence progress: Retained Logic waits for the predecessor, Progress Override does not", () => {
    const acts = [act("P", 4), act("S", 6, { status: "IN_PROGRESS", actualStart: "2026-01-05", remainingDuration: 2 })];
    const retained = run(acts, [rel("P", "S")], { dataDate: "2026-01-12", progressMode: "RETAINED_LOGIC" });
    // P: Mon 12 – Thu 15; S remainder Fri 16 – Mon 19
    expect(retained.activities.get("S")).toMatchObject({ remainingStart: "2026-01-16", earlyFinish: "2026-01-19" });
    const override = run(acts, [rel("P", "S")], { dataDate: "2026-01-12", progressMode: "PROGRESS_OVERRIDE" });
    expect(override.activities.get("S")).toMatchObject({ remainingStart: "2026-01-12", earlyFinish: "2026-01-13" });
  });
});

describe("backward pass, floats and critical flags", () => {
  it("must-finish-by earlier than the early finish gives negative float", () => {
    // Must finish by Mon 12; B late start Thu 8, A late finish Wed 7 → TF = −2 for both.
    const r = run([act("A", 5), act("B", 3)], [rel("A", "B")], { mustFinishBy: "2026-01-12" });
    expect(dates(r, "A")).toEqual(["2026-01-05", "2026-01-09", "2026-01-01", "2026-01-07", -2]);
    expect(dates(r, "B")).toEqual(["2026-01-12", "2026-01-14", "2026-01-08", "2026-01-12", -2]);
    expect(r.activities.get("A")!.isCritical).toBe(true);
  });

  it("open-ended activities: float to the project finish, or zero when set critical", () => {
    const acts = [act("A", 5), act("B", 3), act("C", 2)];
    expect(run(acts, [rel("A", "B")]).activities.get("C")!.totalFloat).toBe(6);
    expect(run(acts, [rel("A", "B")], { openEndedCritical: true }).activities.get("C")!.totalFloat).toBe(0);
  });

  it("critical / near-critical thresholds (0, 5, 10 days) and longest path definition", () => {
    const acts = [act("A", 5), act("B", 3), act("C", 2)];
    const t0 = run(acts, [rel("A", "B")], { criticalThresholdDays: 0, nearCriticalThresholdDays: 5 });
    expect(t0.activities.get("C")).toMatchObject({ isCritical: false, isNearCritical: false });
    const t10 = run(acts, [rel("A", "B")], { criticalThresholdDays: 10, nearCriticalThresholdDays: 10 });
    expect(t10.activities.get("C")!.isCritical).toBe(true);
    const t5 = run(acts, [rel("A", "B")], { criticalThresholdDays: 0, nearCriticalThresholdDays: 10 });
    expect(t5.activities.get("C")!.isNearCritical).toBe(true);
    // Zero float is not enough under the longest-path definition: an open end with openEndedCritical has TF 0 but is not on the longest path.
    const lp = run(acts, [rel("A", "B")], { criticalDefinition: "LONGEST_PATH", openEndedCritical: true });
    expect(lp.activities.get("C")).toMatchObject({ totalFloat: 0, isCritical: false });
    expect(lp.activities.get("A")!.isCritical).toBe(true);
  });

  it("a started activity whose finish drives nothing (SS successor only) floats to the project finish", () => {
    const r = run([act("A", 6, { status: "IN_PROGRESS", actualStart: "2026-01-05", remainingDuration: 1 }), act("B", 5)], [rel("A", "B", "SS", 1)], { dataDate: "2026-01-12" });
    // A finishes Mon 12, B (driven by the data date) Mon 12 – Fri 16 → A float Tue 13 … Fri 16 = 4
    expect(r.activities.get("A")).toMatchObject({ earlyFinish: "2026-01-12", lateFinish: "2026-01-16", totalFloat: 4 });
  });

  it("start float vs finish float", () => {
    const acts = [act("A", 5), act("B", 3), act("C", 2)];
    expect(run(acts, [rel("A", "B")], { totalFloatMode: "START_FLOAT" }).activities.get("C")!.totalFloat).toBe(6);
  });

  it("milestones: start milestone at the data date, finish milestone at the end of its predecessor", () => {
    const r = run([act("M0", 0, { type: "START_MILESTONE" }), act("A", 5), act("M1", 0, { type: "FINISH_MILESTONE" })], [rel("M0", "A"), rel("A", "M1")]);
    expect(dates(r, "M0")).toEqual(["2026-01-05", "2026-01-05", "2026-01-05", "2026-01-05", 0]);
    expect(dates(r, "A").slice(0, 2)).toEqual(["2026-01-05", "2026-01-09"]);
    expect(dates(r, "M1")).toEqual(["2026-01-09", "2026-01-09", "2026-01-09", "2026-01-09", 0]);
    expect(r.longestPath).toEqual(["M0", "A", "M1"]);
  });
});

describe("circular logic and unsupported activity types", () => {
  it("circular logic stops the calculation and lists the loop", () => {
    const r = runCpm([act("A", 2), act("B", 2), act("C", 2)], [rel("A", "B"), rel("B", "C"), rel("C", "A")], settings());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.cycles[0]!.sort()).toEqual(["A", "B", "C"]);
  });

  it("level of effort activities are not scheduled and reported", () => {
    const r = run([act("A", 2), act("L", 10, { type: "LEVEL_OF_EFFORT" })], [rel("A", "L")]);
    expect(r.activities.get("L")!.scheduled).toBe(false);
    expect(r.unsupported.join(" ")).toMatch(/Level of Effort/);
  });
});
