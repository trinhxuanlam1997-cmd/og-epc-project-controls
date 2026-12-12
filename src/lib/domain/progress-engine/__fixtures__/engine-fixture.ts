/**
 * SAMPLE DATA for engine tests — fictitious, values chosen so that every expected result can be
 * checked by hand (see engine.test.ts for the arithmetic).
 *
 * Data date 2026-03-11, 7-day calendar.
 *   A1 Engineering   100 mh  BL 03-01…03-11  COMPLETED   phys 100 dur 100  (planned 100 %)
 *   A2 Engineering   300 mh  BL 03-01…03-21  IN PROGRESS phys 50  dur 40   rem 10 (planned 50 %)
 *   A3 Construction  600 mh  BL 03-06…03-16  NOT STARTED phys 0   rem 10, current start 03-12 (planned 50 %)
 *   M1 Finish milestone      BL 03-31        NOT STARTED (no weight)
 */
import type { EngineActivity, ProgressRecord, WeightingConfig } from "../types";

const SEVEN_DAYS = { workWeek: [0, 1, 2, 3, 4, 5, 6], holidays: [] };

export const FIXTURE_DATA_DATE = "2026-03-11";

export function fixtureActivity(o: Partial<EngineActivity> & Pick<EngineActivity, "uuid" | "activityId">): EngineActivity {
  return {
    name: o.activityId,
    type: "TASK_DEPENDENT",
    status: "NOT_STARTED",
    phase: "ENGINEERING",
    wbsPath: [{ id: "wbs-e", code: "E", name: "Engineering" }],
    discipline: null,
    area: null,
    system: null,
    calendar: SEVEN_DAYS,
    originalDuration: 10,
    remainingDuration: 10,
    baselineStart: null,
    baselineFinish: null,
    blStart: null,
    blFinish: null,
    currentStart: null,
    currentFinish: null,
    actualStart: null,
    actualFinish: null,
    physicalPct: 0,
    durationPct: 0,
    budgetedManhours: 0,
    totalFloat: null,
    ...o,
  };
}

export function fixtureActivities(): EngineActivity[] {
  return [
    fixtureActivity({
      uuid: "a1", activityId: "A1", status: "COMPLETED", budgetedManhours: 100, originalDuration: 10, remainingDuration: 0,
      baselineStart: "2026-03-01", baselineFinish: "2026-03-11", blStart: "2026-03-01", blFinish: "2026-03-11",
      currentStart: "2026-03-01", currentFinish: "2026-03-10", actualStart: "2026-03-01", actualFinish: "2026-03-10", physicalPct: 100, durationPct: 100,
      discipline: { id: "d-eng", code: "ENG", name: "Engineering" },
    }),
    fixtureActivity({
      uuid: "a2", activityId: "A2", status: "IN_PROGRESS", budgetedManhours: 300, originalDuration: 20, remainingDuration: 10,
      baselineStart: "2026-03-01", baselineFinish: "2026-03-21", blStart: "2026-03-01", blFinish: "2026-03-21",
      currentStart: "2026-03-02", currentFinish: "2026-03-20", actualStart: "2026-03-02", physicalPct: 50, durationPct: 40,
      discipline: { id: "d-eng", code: "ENG", name: "Engineering" },
    }),
    fixtureActivity({
      uuid: "a3", activityId: "A3", phase: "CONSTRUCTION", budgetedManhours: 600, originalDuration: 10, remainingDuration: 10,
      wbsPath: [{ id: "wbs-c", code: "C", name: "Construction" }],
      baselineStart: "2026-03-06", baselineFinish: "2026-03-16", blStart: "2026-03-06", blFinish: "2026-03-16",
      currentStart: "2026-03-12", currentFinish: "2026-03-21",
      discipline: { id: "d-pip", code: "PIP", name: "Piping" },
    }),
    fixtureActivity({
      uuid: "m1", activityId: "M1", type: "FINISH_MILESTONE", phase: "COMMISSIONING", originalDuration: 0, remainingDuration: 0,
      wbsPath: [{ id: "wbs-m", code: "M", name: "Milestones" }],
      baselineStart: "2026-03-31", baselineFinish: "2026-03-31", blStart: "2026-03-31", blFinish: "2026-03-31",
      currentStart: "2026-03-31", currentFinish: "2026-03-31",
    }),
  ];
}

/** Progress recorded one week earlier (03-04). */
export const FIXTURE_RECORDS: ProgressRecord[] = [
  { activityUuid: "a1", dataDate: "2026-03-04", status: "IN_PROGRESS", physicalPct: 60, actualStart: "2026-03-01", actualFinish: null, remainingDuration: 4 },
  { activityUuid: "a2", dataDate: "2026-03-04", status: "IN_PROGRESS", physicalPct: 20, actualStart: "2026-03-02", actualFinish: null, remainingDuration: 16 },
];

export function approvedConfig(o: Partial<WeightingConfig> = {}): WeightingConfig {
  return {
    id: "cfg-1",
    version: 1,
    name: "Test",
    status: "APPROVED",
    activityWeightMethod: "BUDGET_MANHOURS",
    groupDimension: "NONE",
    groupWbsLevel: null,
    groupWeightMethod: "DERIVED",
    actualProgressBasis: "PHYSICAL",
    plannedProgressMethod: "LINEAR_CALENDAR_DAYS",
    plannedDatesSource: "ACTIVE_BASELINE",
    approvedAt: "2026-02-01T00:00:00Z",
    ...o,
  };
}
