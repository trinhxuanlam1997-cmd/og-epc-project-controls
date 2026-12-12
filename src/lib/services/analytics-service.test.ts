import { describe, expect, it } from "vitest";
import { computeExecutiveKpis } from "@/lib/domain/kpis";
import { getSampleDatasets } from "@/lib/sample-data";
import {
  buildConstraintView,
  buildCriticalPathView,
  buildExecutiveSummary,
  buildPhaseView,
  filterDatasetByPhase,
} from "./analytics-service";

const dataset = getSampleDatasets()[0]!;
const date = dataset.project.dataDate;

describe("analytics service (on SAMPLE DATA)", () => {
  it("executive summary KPIs come from the dataset calculations", () => {
    const summary = buildExecutiveSummary(dataset, date);
    expect(summary.kpis).toEqual(computeExecutiveKpis(dataset, date));
    expect(summary.sCurve.length).toBeGreaterThan(10);
    expect(summary.disciplineProgress.map((g) => g.key)[0]).toBe("Engineering");
    expect(summary.areaProgress).toHaveLength(dataset.project.areas.length);
    expect(summary.milestones).toHaveLength(dataset.milestones.length);
    expect(summary.criticalActivities.length).toBeLessThanOrEqual(12);
    const shareSum = summary.disciplineProgress.reduce((s, g) => s + g.weightShare, 0);
    expect(shareSum).toBeCloseTo(100, 6);
  });

  it("phase filter keeps only the phase's activities and milestones", () => {
    const subset = filterDatasetByPhase(dataset, "CONSTRUCTION");
    expect(subset.activities.every((a) => a.phase === "CONSTRUCTION")).toBe(true);
    expect(subset.milestones.every((m) => m.phase === "CONSTRUCTION")).toBe(true);
    const view = buildPhaseView(dataset, "CONSTRUCTION", date);
    expect(view.kpis.totalActivities).toBe(subset.activities.length);
  });

  it("critical path view counts match the critical list", () => {
    const view = buildCriticalPathView(dataset, date);
    const sum = view.criticalByDiscipline.reduce((s, g) => s + g.count, 0);
    expect(sum).toBe(view.criticalActivities.length);
    expect(view.kpis.criticalActivities).toBe(view.criticalActivities.length);
  });

  it("constraint view counts add up to the register size", () => {
    const view = buildConstraintView(dataset, date);
    const total = Object.values(view.counts).reduce((s, n) => s + n, 0);
    expect(total).toBe(dataset.constraints.length);
    expect(view.counts.Open + view.counts.Overdue).toBe(computeExecutiveKpis(dataset, date).openConstraints);
  });

});
