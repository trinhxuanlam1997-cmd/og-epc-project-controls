/**
 * Weighted roll-up and schedule performance.
 *
 *   Overall Actual %  = Σ(weight × Actual %)  / Σ weight
 *   Overall Planned % = Σ(weight × Planned %) / Σ weight
 *   Schedule Variance = Actual % − Planned %                 (percentage points)
 *   PPI               = Actual % ÷ Planned %                 (undefined when Planned % = 0)
 */
import type { ActivityProgress } from "./activity-progress";

export interface WeightedItem {
  weight: number;
  value: number | null;
}

export interface WeightedAverage {
  /** Null when there is no weight or a weighted item has no value. */
  value: number | null;
  totalWeight: number;
  /** Weighted items without a value. */
  missing: number;
}

export function weightedAverage(items: readonly WeightedItem[]): WeightedAverage {
  let total = 0;
  let sum = 0;
  let missing = 0;
  for (const i of items) {
    if (!Number.isFinite(i.weight) || i.weight < 0) throw new Error(`Invalid weight ${i.weight}`);
    if (i.weight === 0) continue;
    total += i.weight;
    if (i.value === null) missing++;
    else sum += i.weight * i.value;
  }
  return { value: total > 0 && missing === 0 ? sum / total : null, totalWeight: total, missing };
}

export type PpiStatus = "CALCULATED" | "NOTHING_PLANNED" | "PROGRESS_BEFORE_PLAN" | "NOT_AVAILABLE";

export interface SchedulePerformance {
  plannedPct: number | null;
  actualPct: number | null;
  /** Actual − Planned, percentage points. */
  scheduleVariance: number | null;
  /** Actual ÷ Planned; null when Planned is 0 or unknown (see ppiStatus). */
  ppi: number | null;
  ppiStatus: PpiStatus;
}

export function schedulePerformance(plannedPct: number | null, actualPct: number | null): SchedulePerformance {
  if (plannedPct === null || actualPct === null) {
    return { plannedPct, actualPct, scheduleVariance: null, ppi: null, ppiStatus: "NOT_AVAILABLE" };
  }
  const scheduleVariance = actualPct - plannedPct;
  if (plannedPct <= 0) {
    return { plannedPct, actualPct, scheduleVariance, ppi: null, ppiStatus: actualPct > 0 ? "PROGRESS_BEFORE_PLAN" : "NOTHING_PLANNED" };
  }
  return { plannedPct, actualPct, scheduleVariance, ppi: actualPct / plannedPct, ppiStatus: "CALCULATED" };
}

export interface GroupProgress extends SchedulePerformance {
  key: string;
  label: string;
  /** Share of the project (0–1). */
  weight: number;
  activityCount: number;
  /** Activities without planned dates (planned % not available). */
  missingPlanned: number;
}

/** Roll-up of activity progress over the activities of a group. */
export function rollUp(
  key: string,
  label: string,
  rows: readonly ActivityProgress[],
  weights: ReadonlyMap<string, number>,
): GroupProgress {
  const planned = weightedAverage(rows.map((r) => ({ weight: weights.get(r.activityUuid) ?? 0, value: r.plannedPct })));
  const actual = weightedAverage(rows.map((r) => ({ weight: weights.get(r.activityUuid) ?? 0, value: r.actualPct })));
  return {
    key,
    label,
    weight: actual.totalWeight,
    activityCount: rows.length,
    missingPlanned: planned.missing,
    ...schedulePerformance(planned.value, actual.value),
  };
}
