import { describe, expect, it } from "vitest";
import { buildNarrative, type NarrativeFacts } from "./narrative";
import { inPeriod, periodProgress, previousPeriod, resolvePeriod } from "./periods";
import { equipmentSummary, hseSummary, type HseRecord } from "./site-metrics";

describe("reporting periods", () => {
  it("daily, weekly and month-to-date periods", () => {
    expect(resolvePeriod("DAILY", "2026-11-27")).toEqual({ kind: "DAILY", start: "2026-11-27", end: "2026-11-27" });
    expect(resolvePeriod("WEEKLY", "2026-11-27")).toEqual({ kind: "WEEKLY", start: "2026-11-21", end: "2026-11-27" });
    expect(resolvePeriod("MONTHLY", "2026-11-27")).toEqual({ kind: "MONTHLY", start: "2026-11-01", end: "2026-11-27" });
    expect(previousPeriod(resolvePeriod("WEEKLY", "2026-11-27"))).toMatchObject({ start: "2026-11-14", end: "2026-11-20" });
    expect(previousPeriod(resolvePeriod("MONTHLY", "2026-03-15"))).toMatchObject({ start: "2026-02-01", end: "2026-02-28" });
    expect(inPeriod("2026-11-21", { start: "2026-11-21", end: "2026-11-27" })).toBe(true);
    expect(inPeriod("2026-11-28", { start: "2026-11-21", end: "2026-11-27" })).toBe(false);
    expect(inPeriod(null, { start: "2026-11-21", end: "2026-11-27" })).toBe(false);
  });

  it("period progress is read at the curve points bracketing the period (no interpolation)", () => {
    const curve = [
      { date: "2026-11-13", currentPlanned: 40, actual: 38 },
      { date: "2026-11-20", currentPlanned: 43, actual: 40 },
      { date: "2026-11-27", currentPlanned: 46.5, actual: 42.2 },
      { date: "2026-12-04", currentPlanned: 50, actual: null },
    ];
    const p = periodProgress(curve, { start: "2026-11-21", end: "2026-11-27" });
    expect(p).toMatchObject({ plannedAtEnd: 46.5, actualAtEnd: 42.2, plannedAtStart: 43, actualAtStart: 40, startPoint: "2026-11-20", endPoint: "2026-11-27" });
    expect(p.plannedInPeriod).toBeCloseTo(3.5, 9);
    expect(p.actualInPeriod).toBeCloseTo(2.2, 9);
    // Period before the curve starts: start values are 0.
    expect(periodProgress(curve, { start: "2026-11-01", end: "2026-11-13" })).toMatchObject({ plannedAtStart: 0, actualInPeriod: 38 });
    // No curve point before the period end: nothing known.
    expect(periodProgress(curve, { start: "2026-10-01", end: "2026-10-31" })).toMatchObject({ plannedAtEnd: null, plannedInPeriod: null });
  });
});

describe("site metrics", () => {
  const rec = (date: string, manhours: number, extra: Partial<HseRecord> = {}): HseRecord => ({ date, manhours, lti: 0, recordable: 0, firstAid: 0, nearMiss: 0, observations: 0, toolboxTalks: 0, permits: 0, ...extra });
  it("HSE period and to-date statistics, frequency rates and days since last recordable", () => {
    const records = [rec("2026-11-01", 100_000, { lti: 1, recordable: 1 }), rec("2026-11-20", 150_000, { recordable: 1, nearMiss: 2 }), rec("2026-11-26", 250_000, { firstAid: 1 }), rec("2026-11-28", 999)];
    const s = hseSummary(records, { start: "2026-11-21", end: "2026-11-27" });
    expect(s.period).toMatchObject({ days: 1, manhours: 250_000, firstAid: 1, recordable: 0, ltifr: 0, trir: 0 });
    expect(s.toDate).toMatchObject({ days: 3, manhours: 500_000, lti: 1, recordable: 2, nearMiss: 2 });
    expect(s.toDate.ltifr).toBeCloseTo(2, 9); // 1 × 1e6 / 5e5
    expect(s.toDate.trir).toBeCloseTo(0.8, 9); // 2 × 2e5 / 5e5
    expect(s).toMatchObject({ lastLti: "2026-11-01", manhoursSinceLastLti: 400_000, daysSinceLastRecordable: 7, firstRecord: "2026-11-01" });
    expect(hseSummary([], { start: "2026-11-21", end: "2026-11-27" }).period.ltifr).toBeNull();
  });

  it("equipment utilisation, availability, idle and shortfall", () => {
    const { rows, total } = equipmentSummary([
      { type: "Mobile crane", planned: 3, onSite: 2, working: 1, breakdown: 1, hours: 9 },
      { type: "Excavator", planned: 2, onSite: 2, working: 2, breakdown: 0, hours: 18 },
      { type: "Mobile crane", planned: 3, onSite: 3, working: 2, breakdown: 0, hours: 18 },
    ]);
    expect(rows.map((r) => r.type)).toEqual(["Excavator", "Mobile crane"]);
    const crane = rows[1]!;
    expect(crane).toMatchObject({ planned: 6, onSite: 5, working: 3, breakdown: 1, idle: 1, hours: 27, shortfall: 1 });
    expect(crane.utilisation).toBeCloseTo(0.6, 9);
    expect(crane.availability).toBeCloseTo(0.8, 9);
    expect(total).toMatchObject({ planned: 8, onSite: 7, working: 5 });
    expect(equipmentSummary([]).total.utilisation).toBeNull();
  });
});

describe("automated narrative", () => {
  const base: NarrativeFacts = {
    kind: "WEEKLY",
    svTolerance: 0.5,
    progress: { available: true, unavailableReason: null, planned: 46.5, actual: 42.2, variance: -4.3, plannedInPeriod: 3.5, actualInPeriod: 2.2 },
    disciplines: [
      { label: "Piping", weight: 0.3, variance: -10 },
      { label: "Civil", weight: 0.2, variance: -1 },
      { label: "Electrical", weight: 0.2, variance: 1 },
    ],
    critical: {
      criticalCount: 12,
      delayed: [
        { activityId: "A100-PIP-ERC", name: "Pipe erection", delayDays: 40, discipline: "Piping", hasActiveRecovery: true, recordedFactors: ["Open constraint CR-011 (Engineering)"] },
        { activityId: "A200-ELE-CBL", name: "Cable pulling", delayDays: 12, discipline: "Electrical", hasActiveRecovery: false, recordedFactors: [] },
      ],
    },
    workfront: { activities: 15, notReady: 8, blockingByCondition: [{ label: "Work Permit", count: 2 }, { label: "Material Availability", count: 5 }] },
    milestones: { total: 10, overdue: 1, delayed: 2, achievedInPeriod: 1 },
    manpower: { planned: 874, actual: 760, shortage: 120 },
    productivity: { factor: 0.86, periodManhours: 12_000 },
    constraints: { open: 5, overdue: 4, onCritical: 1, raisedInPeriod: 1, closedInPeriod: 0 },
    recovery: { active: 2, behind: 2, awaitingApproval: 1 },
    hse: { lti: 0, recordable: 0, firstAid: 1, nearMiss: 3, manhours: 60_000 },
    dataGaps: [],
  };
  const byKey = (f: NarrativeFacts) => new Map(buildNarrative(f).map((s) => [s.key, s]));

  it("states the facts with their evidence", () => {
    const n = byKey(base);
    expect(n.get("progress-behind")!.text).toBe("Actual progress (42.2%) is behind planned progress (46.5%) by 4.3 percentage points.");
    expect(n.get("progress-behind")!.evidence).toContain("Variance -4.3 pts");
    expect(n.get("period-progress-low")).toBeDefined();
    // Piping contributes 0.3 × −10 = −3 of −3.2 → driver.
    expect(n.get("variance-driver")!.text).toBe("Piping activities are driving the current schedule variance (94% of the negative contribution).");
    expect(n.get("critical-recovery-needed")!.text).toContain("One critical activity requires recovery actions");
    expect(n.get("critical-recovery-needed")!.evidence).toEqual(["A200-ELE-CBL Cable pulling: +12 d"]);
    expect(n.get("workfront-blocking")!.text).toBe("Material Availability is affecting workfront readiness: it blocks 5 activities of the 8 not ready.");
    expect(n.get("manpower-short")!.tone).toBe("negative");
    expect(n.get("productivity")!.text).toContain("below norm (PF 0.86)");
    expect(n.get("hse-ok")!.text).toContain("60,000 manhours");
  });

  it("never invents a delay cause: only recorded factors, otherwise 'not recorded'", () => {
    const n = byKey(base);
    expect(n.get("delay-factors-A100-PIP-ERC")!.text).toBe("Recorded factors for the delay of A100-PIP-ERC (+40 d): Open constraint CR-011 (Engineering).");
    expect(n.has("delay-factors-A200-ELE-CBL")).toBe(false);
    expect(n.get("delay-cause-not-recorded")!.text).toContain("No delay cause is recorded in the database for 1 delayed critical activity (A200-ELE-CBL)");
  });

  it("spread variance, ahead / on plan, unavailable progress and data gaps", () => {
    const spread = byKey({ ...base, disciplines: [{ label: "Piping", weight: 0.2, variance: -2 }, { label: "Civil", weight: 0.2, variance: -2 }, { label: "Mech", weight: 0.2, variance: -2 }] });
    expect(spread.has("variance-driver")).toBe(false);
    expect(spread.get("variance-spread")!.text).toContain("Piping, Civil, Mech");
    // Activities without a discipline are never named as the driving discipline.
    const unassigned = byKey({ ...base, disciplines: [{ label: "No discipline", weight: 1, variance: -65, unassigned: true }] });
    expect(unassigned.has("variance-driver")).toBe(false);
    expect(unassigned.get("variance-unassigned")!.text).toBe("100% of the negative schedule variance comes from activities without a discipline: the driving discipline cannot be identified until disciplines are assigned.");
    expect(byKey({ ...base, progress: { ...base.progress, actual: 47.5, variance: 1 } }).has("progress-ahead")).toBe(true);
    const onPlan = byKey({ ...base, progress: { ...base.progress, actual: 46.3, variance: -0.2 } });
    expect(onPlan.has("progress-on-plan")).toBe(true);
    expect(onPlan.has("variance-driver")).toBe(false);
    const none = buildNarrative({ ...base, progress: { available: false, unavailableReason: "no approved weighting configuration", planned: null, actual: null, variance: null, plannedInPeriod: null, actualInPeriod: null }, critical: null, workfront: null, milestones: null, manpower: null, productivity: null, constraints: null, recovery: null, hse: null, dataGaps: ["Equipment: no confirmed daily site record for the period."] });
    expect(none.map((s) => s.text)).toEqual(["Progress is not reported: no approved weighting configuration.", "Equipment: no confirmed daily site record for the period."]);
  });

  it("reports material shortage and risks only when they are provided, with evidence", () => {
    expect([...byKey(base).keys()].some((k) => k.startsWith("materials") || k.startsWith("risks"))).toBe(false);
    const n = byKey({ ...base, materials: { items: 40, late: 2, shortItems: 5, lookaheadTo: "2026-12-25" }, risks: { active: 9, extremeOrHigh: 3, expectedDelayDays: 12.34, overdueActions: 4 } });
    expect(n.get("materials-short")).toMatchObject({ tone: "negative", text: "5 material items not fully received with a need date up to 2026-12-25, 2 already late.", evidence: ["40 MTO items tracked"] });
    expect(n.get("risks-active")).toMatchObject({ tone: "warning", text: "9 active risks (3 Extreme / High); 4 mitigation actions overdue.", evidence: ["Expected schedule delay Σ probability × impact: 12.3 days"] });
    const ok = byKey({ ...base, materials: { items: 3, late: 0, shortItems: 0, lookaheadTo: "2026-12-25" }, risks: { active: 0, extremeOrHigh: 0, expectedDelayDays: 0, overdueActions: 0 } });
    expect(ok.get("materials-ok")?.tone).toBe("positive");
    expect(ok.has("risks-active")).toBe(false);
  });

  it("positive statements when nothing is late", () => {
    const n = byKey({ ...base, critical: { criticalCount: 3, delayed: [] }, workfront: { activities: 4, notReady: 0, blockingByCondition: [] }, milestones: { total: 3, overdue: 0, delayed: 0, achievedInPeriod: 0 }, constraints: { open: 0, overdue: 0, onCritical: 0, raisedInPeriod: 0, closedInPeriod: 0 }, hse: { lti: 1, recordable: 1, firstAid: 0, nearMiss: 0, manhours: 1000 } });
    expect(n.has("critical-ok")).toBe(true);
    expect(n.has("delay-cause-not-recorded")).toBe(false);
    expect(n.has("workfront-ready")).toBe(true);
    expect(n.has("milestones-ok")).toBe(true);
    expect(n.has("constraints-none")).toBe(true);
    expect(n.get("hse-incident")!.text).toBe("1 recordable injury (1 LTI) reported in the period.");
  });
});
