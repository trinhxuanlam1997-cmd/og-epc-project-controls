import type { Activity } from "@/lib/types/project";

/** Builds a test activity with sensible defaults; override any field. */
export function makeActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: "A-001",
    name: "Test Activity",
    discipline: "Piping",
    phase: "CONSTRUCTION",
    areaCode: "A100",
    budgetManhours: 100,
    plannedStart: "2026-01-01",
    plannedFinish: "2026-01-11",
    currentStart: "2026-01-01",
    currentFinish: "2026-01-11",
    baselineTotalFloat: 10,
    plannedHeadcount: 10,
    currentHeadcount: 10,
    ...overrides,
  };
}
