import { describe, expect, it } from "vitest";
import { calculateProjectProgress, type ProgressReport } from "../progress-engine/engine";
import { approvedConfig, FIXTURE_DATA_DATE, FIXTURE_RECORDS, fixtureActivities } from "../progress-engine/__fixtures__/engine-fixture";
import { progressByKey } from "./breakdown";
import { activityMatches, isFiltered, NO_FILTER, recordMatches } from "./filters";
import { manpowerAt, manpowerHistogram, type ManpowerEntry } from "./manpower";
import { buildSCurve, forecastPercentAt } from "./s-curve";
import { buildTimeline, endOfMonth, nextPeriodEnd } from "./timeline";

const weights = new Map([["a1", 0.1], ["a2", 0.3], ["a3", 0.6]]);
const curve = (timeline: string[]) =>
  buildSCurve({ activities: fixtureActivities(), weights, config: approvedConfig(), records: FIXTURE_RECORDS, currentDataDate: FIXTURE_DATA_DATE, dataDate: FIXTURE_DATA_DATE, timeline });

describe("timeline", () => {
  it("weekly points are aligned on the data date and cover the range", () => {
    expect(buildTimeline("2026-03-01", "2026-03-31", "2026-03-11", "WEEK")).toEqual(["2026-02-25", "2026-03-04", "2026-03-11", "2026-03-18", "2026-03-25", "2026-04-01"]);
  });
  it("monthly points are month ends plus the data date", () => {
    expect(buildTimeline("2026-01-15", "2026-03-20", "2026-02-11", "MONTH")).toEqual(["2026-01-31", "2026-02-11", "2026-02-28", "2026-03-31"]);
  });
  it("month ends, leap years and look-ahead", () => {
    expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
    expect(endOfMonth("2026-12-05")).toBe("2026-12-31");
    expect(nextPeriodEnd("2026-03-11", "WEEK")).toBe("2026-03-18");
    expect(nextPeriodEnd("2026-03-11", "MONTH")).toBe("2026-03-31");
    expect(nextPeriodEnd("2026-03-31", "MONTH")).toBe("2026-04-30");
    expect(() => buildTimeline("2026-03-10", "2026-03-01", "2026-03-05", "WEEK")).toThrow();
  });
});

describe("S-curve (SAMPLE fixture)", () => {
  const points = curve(["2026-03-04", "2026-03-11", "2026-03-18", "2026-03-25"]);
  const at = (d: string) => points.find((p) => p.date === d)!;

  it("baseline progress = engine planned progress", () => {
    expect(at("2026-03-04").baseline).toBeCloseTo(7.5, 10);
    expect(at("2026-03-11").baseline).toBeCloseTo(55, 10);
  });

  it("current planned progress uses the current schedule dates", () => {
    // A1 current 03-01→03-10 = 100 %, A2 03-02→03-20 = 9/18 = 50 %, A3 starts 03-12 = 0 % → 10 + 15 = 25
    expect(at("2026-03-11").currentPlanned).toBeCloseTo(25, 10);
  });

  it("actual progress from history up to the data date only", () => {
    expect(at("2026-03-04").actual).toBeCloseTo(12, 10);
    expect(at("2026-03-11").actual).toBeCloseTo(25, 10);
    expect(at("2026-03-18").actual).toBeNull();
  });

  it("forecast starts at the actual progress of the data date and reaches 100 % at the forecast finish", () => {
    expect(at("2026-03-04").forecast).toBeNull();
    expect(at("2026-03-11").forecast).toBeCloseTo(25, 10);
    // A2: 50 + 50 × 7/9 ; A3: 6/9 × 100 → 10 + 0.3 × 88.889 + 0.6 × 66.667 = 76.667
    expect(at("2026-03-18").forecast).toBeCloseTo(76.6667, 3);
    expect(at("2026-03-25").forecast).toBe(100);
  });

  it("actual progress before the first recorded data date is unknown (blank, not 0 %)", () => {
    const p = buildSCurve({ activities: fixtureActivities(), weights, config: approvedConfig(), records: [], currentDataDate: FIXTURE_DATA_DATE, dataDate: FIXTURE_DATA_DATE, timeline: ["2026-03-04", "2026-03-11"], firstActualDate: FIXTURE_DATA_DATE });
    expect(p.map((x) => x.actual)).toEqual([null, expect.closeTo(25, 9)]);
  });

  it("forecast of a single activity", () => {
    const f = { progressAtDataDate: 40, begin: "2026-03-11", finish: "2026-03-21", completed: false };
    expect(forecastPercentAt(f, "2026-03-16")).toBe(70);
    expect(forecastPercentAt(f, "2026-03-21")).toBe(100);
    expect(forecastPercentAt({ ...f, finish: null }, "2026-03-16")).toBeNull();
    expect(forecastPercentAt({ ...f, completed: true }, "2026-03-12")).toBe(100);
  });
});

describe("filters", () => {
  const acts = fixtureActivities();
  it("activity filter by discipline, contractor and area (any ancestor)", () => {
    const a = { ...acts[0]!, contractor: { id: "c1", code: "C1", name: "C1" }, areaAncestors: [{ id: "u1", code: "U1", name: "Unit 1", areaType: "UNIT" }, { id: "z1", code: "Z1", name: "Zone 1", areaType: "ZONE" }] };
    expect(activityMatches(a, NO_FILTER)).toBe(true);
    expect(activityMatches(a, { ...NO_FILTER, disciplineId: "d-eng" })).toBe(true);
    expect(activityMatches(a, { ...NO_FILTER, disciplineId: "d-pip" })).toBe(false);
    expect(activityMatches(a, { ...NO_FILTER, areaId: "z1" })).toBe(true);
    expect(activityMatches(a, { ...NO_FILTER, areaId: "z9" })).toBe(false);
    expect(activityMatches(a, { ...NO_FILTER, contractorId: "c2" })).toBe(false);
    expect(isFiltered(NO_FILTER)).toBe(false);
  });
  it("records booked on a child area match a zone filter", () => {
    const parents = new Map([["u1", "z1"], ["z1", null]]);
    expect(recordMatches({ disciplineId: null, areaId: "u1", contractorId: null }, { ...NO_FILTER, areaId: "z1" }, parents)).toBe(true);
    expect(recordMatches({ disciplineId: null, areaId: null, contractorId: null }, { ...NO_FILTER, areaId: "z1" }, parents)).toBe(false);
  });
});

describe("filtered engine progress (weights of the whole project)", () => {
  const run = (scope?: (a: ReturnType<typeof fixtureActivities>[number]) => boolean): ProgressReport => {
    const r = calculateProjectProgress({
      currentDataDate: FIXTURE_DATA_DATE, dataDate: FIXTURE_DATA_DATE, config: approvedConfig(), manualWeights: [], activities: fixtureActivities(),
      progressRecords: FIXTURE_RECORDS, availableDates: ["2026-03-04"], scope,
    });
    if (!r.ok) throw new Error(r.message);
    return r;
  };
  it("Engineering discipline only: (0.1×100 + 0.3×50) / 0.4 = 62.5", () => {
    const r = run((a) => a.discipline?.id === "d-eng");
    expect(r.overall.actualPct).toBeCloseTo(62.5, 10);
    expect(r.overall.plannedPct).toBeCloseTo(62.5, 10);
    expect(r.overall.weight).toBeCloseTo(0.4, 10);
    expect(r.counts.activities).toBe(2);
    expect(r.history[0]!.actualPct).toBeCloseTo((0.1 * 60 + 0.3 * 20) / 0.4, 10);
  });
  it("a filter without matching activities gives no progress (not zero)", () => {
    expect(run(() => false).overall).toMatchObject({ actualPct: null, plannedPct: null, ppiStatus: "NOT_AVAILABLE" });
  });
  it("breakdown by discipline", () => {
    const groups = progressByKey(run().activities, (r) => (r.activityId === "A3" ? { key: "PIP", label: "Piping" } : { key: "ENG", label: "Engineering" }));
    expect(groups.map((g) => [g.key, g.actualPct, g.plannedPct, Math.round(g.weight * 100)])).toEqual([["ENG", 62.5, 62.5, 40], ["PIP", 0, 50, 60]]);
  });
});

describe("manpower", () => {
  const e = (reportDate: string, planned: number, actual: number | null, forecast: number | null, disciplineId = "d1", areaId: string | null = "u1"): ManpowerEntry => ({ reportDate, planned, actual, forecast, disciplineId, areaId, contractorId: "c1" });
  const entries = [
    e("2026-03-06", 10, 8, null), e("2026-03-06", 5, 6, null, "d2"),
    e("2026-03-13", 12, 11, null), e("2026-03-13", 5, 5, null, "d2", null),
    e("2026-03-20", 14, null, 15), e("2026-04-03", 10, null, 9),
  ];
  const parents = new Map([["u1", "z1"]]);
  it("weekly histogram sums the rows of each report date", () => {
    expect(manpowerHistogram(entries, NO_FILTER, parents, "WEEK")).toEqual([
      { date: "2026-03-06", planned: 15, actual: 14, forecast: null },
      { date: "2026-03-13", planned: 17, actual: 16, forecast: null },
      { date: "2026-03-20", planned: 14, actual: null, forecast: 15 },
      { date: "2026-04-03", planned: 10, actual: null, forecast: 9 },
    ]);
  });
  it("monthly histogram averages the weeks of the month", () => {
    expect(manpowerHistogram(entries, NO_FILTER, parents, "MONTH")).toEqual([
      { date: "2026-03-31", planned: 15.3, actual: 15, forecast: 15 },
      { date: "2026-04-30", planned: 10, actual: null, forecast: 9 },
    ]);
  });
  it("filters by discipline / zone and date range", () => {
    expect(manpowerHistogram(entries, { ...NO_FILTER, disciplineId: "d2" }, parents, "WEEK").map((p) => p.actual)).toEqual([6, 5]);
    expect(manpowerHistogram(entries, { ...NO_FILTER, areaId: "z1" }, parents, "WEEK").map((p) => p.planned)).toEqual([15, 12, 14, 10]);
    expect(manpowerHistogram(entries, NO_FILTER, parents, "WEEK", { from: "2026-03-10", to: "2026-03-25" }).map((p) => p.date)).toEqual(["2026-03-13", "2026-03-20"]);
  });
  it("total manpower at the data date = latest recorded actual", () => {
    expect(manpowerAt(entries, NO_FILTER, parents, "2026-03-16")).toEqual({ date: "2026-03-13", actual: 16, planned: 17 });
    expect(manpowerAt(entries, NO_FILTER, parents, "2026-03-01")).toBeNull();
  });
});
