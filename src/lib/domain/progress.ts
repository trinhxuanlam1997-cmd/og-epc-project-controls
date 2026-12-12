import type { IsoDate } from "@/lib/types/project";
import { compareDates, diffDays } from "./dates";

export interface WeightedValue {
  weight: number;
  /** Percent complete, 0–100. */
  percent: number;
}

export function clampPercent(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * Linear (straight-line) percent complete of a duration-based item at `date`.
 * 0 before start, 100 on/after finish. Zero-duration items jump to 100 on the finish date.
 */
export function linearPercentAt(start: IsoDate, finish: IsoDate, date: IsoDate): number {
  if (compareDates(finish, start) < 0) {
    throw new Error(`Finish (${finish}) is before start (${start})`);
  }
  if (compareDates(date, finish) >= 0) return 100;
  if (compareDates(date, start) <= 0) return 0;
  const duration = diffDays(start, finish);
  return clampPercent((diffDays(start, date) / duration) * 100);
}

/**
 * Weighted percent complete: Σ(weight × percent) / Σ(weight).
 * Returns 0 when total weight is 0. Negative weights are rejected.
 */
export function weightedPercent(items: readonly WeightedValue[]): number {
  let totalWeight = 0;
  let earned = 0;
  for (const item of items) {
    if (item.weight < 0) throw new Error("Weight must not be negative");
    totalWeight += item.weight;
    earned += item.weight * clampPercent(item.percent);
  }
  return totalWeight === 0 ? 0 : earned / totalWeight;
}

/** Schedule variance in percentage points: actual − planned. */
export function scheduleVariance(plannedPercent: number, actualPercent: number): number {
  return actualPercent - plannedPercent;
}

/**
 * Progress Performance Index: actual ÷ planned progress.
 * Returns null when nothing was planned yet (index undefined).
 */
export function progressPerformanceIndex(plannedPercent: number, actualPercent: number): number | null {
  if (plannedPercent <= 0) return null;
  return actualPercent / plannedPercent;
}
