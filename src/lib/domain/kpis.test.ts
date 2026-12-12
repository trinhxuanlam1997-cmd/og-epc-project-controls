import { describe, expect, it } from "vitest";
import type { ProjectDataset } from "@/lib/types/project";
import { computeExecutiveKpis, countHealth, ppiHealth, scheduleVarianceHealth } from "./kpis";
import { makeActivity } from "./test-fixtures";

const dataset: ProjectDataset = {
  project: {
    id: "P1",
    code: "P1",
    name: "Test",
    client: "Client",
    location: "Site",
    contractType: "EPC LSTK",
    description: "",
    startDate: "2026-01-01",
    plannedFinishDate: "2026-02-01",
    dataDate: "2026-01-11",
    areas: [{ code: "A100", name: "Area 100" }],
  },
  activities: [
    // Completed on time.
    makeActivity({ id: "1", budgetManhours: 100, plannedFinish: "2026-01-06", currentFinish: "2026-01-06", plannedHeadcount: 5, currentHeadcount: 5 }),
    // Running late, zero float → critical.
    makeActivity({ id: "2", budgetManhours: 300, plannedStart: "2026-01-01", plannedFinish: "2026-01-11", currentStart: "2026-01-06", currentFinish: "2026-01-16", baselineTotalFloat: 0, plannedHeadcount: 10, currentHeadcount: 8 }),
  ],
  milestones: [
    { id: "M1", name: "Done", phase: "ENGINEERING", baselineDate: "2026-01-05", currentDate: "2026-01-05" },
    { id: "M2", name: "Late", phase: "CONSTRUCTION", baselineDate: "2026-01-20", currentDate: "2026-01-25" },
  ],
  constraints: [
    { id: "C1", title: "Open", category: "Material", discipline: "Piping", areaCode: "A100", owner: "X", raisedDate: "2026-01-02", requiredDate: "2026-01-20", closedDate: null },
    { id: "C2", title: "Overdue", category: "Permit", discipline: "Civil", areaCode: "A100", owner: "X", raisedDate: "2026-01-02", requiredDate: "2026-01-05", closedDate: null },
    { id: "C3", title: "Closed", category: "Permit", discipline: "Civil", areaCode: "A100", owner: "X", raisedDate: "2026-01-02", requiredDate: "2026-01-05", closedDate: "2026-01-04" },
  ],
};

describe("computeExecutiveKpis", () => {
  const kpis = computeExecutiveKpis(dataset, "2026-01-11");

  it("computes weighted planned/actual progress, variance and PPI", () => {
    // planned: 100*100 + 300*100 → 100; actual: 100*100 + 300*50 → 62.5
    expect(kpis.plannedProgress).toBe(100);
    expect(kpis.actualProgress).toBe(62.5);
    expect(kpis.scheduleVariance).toBe(-37.5);
    expect(kpis.ppi).toBe(0.625);
  });

  it("counts activities, milestones, manpower and constraints", () => {
    expect(kpis.totalActivities).toBe(2);
    expect(kpis.completedActivities).toBe(1);
    expect(kpis.inProgressActivities).toBe(1);
    expect(kpis.criticalActivities).toBe(1);
    expect(kpis.totalMilestones).toBe(2);
    expect(kpis.delayedMilestones).toBe(1);
    // Only activity 2 is active on 2026-01-11 (current window 01-06..01-16, planned 01-01..01-11).
    expect(kpis.totalManpower).toBe(8);
    expect(kpis.plannedManpower).toBe(10);
    expect(kpis.openConstraints).toBe(2);
    expect(kpis.overdueConstraints).toBe(1);
  });
});

describe("KPI health", () => {
  it("classifies schedule variance", () => {
    expect(scheduleVarianceHealth(0.5)).toBe("good");
    expect(scheduleVarianceHealth(-2)).toBe("warning");
    expect(scheduleVarianceHealth(-5)).toBe("critical");
  });

  it("classifies PPI", () => {
    expect(ppiHealth(null)).toBe("neutral");
    expect(ppiHealth(1.01)).toBe("good");
    expect(ppiHealth(0.95)).toBe("warning");
    expect(ppiHealth(0.8)).toBe("critical");
  });

  it("classifies counts", () => {
    expect(countHealth(0, 2)).toBe("good");
    expect(countHealth(2, 2)).toBe("warning");
    expect(countHealth(3, 2)).toBe("critical");
  });
});
