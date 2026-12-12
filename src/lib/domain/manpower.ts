import type { Activity, IsoDate } from "@/lib/types/project";
import { compareDates } from "./dates";

/** True when `date` lies within [start, finish] (inclusive). */
export function isActiveOn(start: IsoDate, finish: IsoDate, date: IsoDate): boolean {
  return compareDates(date, start) >= 0 && compareDates(date, finish) <= 0;
}

/** Planned headcount on `date` (activities active in the baseline window). */
export function plannedHeadcountOn(activities: readonly Activity[], date: IsoDate): number {
  return activities.reduce(
    (sum, a) => sum + (isActiveOn(a.plannedStart, a.plannedFinish, date) ? a.plannedHeadcount : 0),
    0,
  );
}

/** Current (actual / forecast) headcount on `date` (activities active in the current window). */
export function currentHeadcountOn(activities: readonly Activity[], date: IsoDate): number {
  return activities.reduce(
    (sum, a) => sum + (isActiveOn(a.currentStart, a.currentFinish, date) ? a.currentHeadcount : 0),
    0,
  );
}

export interface ManpowerWeek {
  date: IsoDate;
  planned: number;
  /** Actual headcount per group; null after the reporting date. */
  actualByGroup: Record<string, number> | null;
  /** Sum of actual headcount; null after the reporting date. */
  actualTotal: number | null;
}

/**
 * Weekly manpower histogram: planned total plus actual headcount split by `groupOf`,
 * with actuals only up to the reporting date.
 */
export function buildManpowerHistogram(
  activities: readonly Activity[],
  dates: readonly IsoDate[],
  reportingDate: IsoDate,
  groupOf: (activity: Activity) => string,
): ManpowerWeek[] {
  return dates.map((date) => {
    const planned = plannedHeadcountOn(activities, date);
    if (compareDates(date, reportingDate) > 0) {
      return { date, planned, actualByGroup: null, actualTotal: null };
    }
    const actualByGroup: Record<string, number> = {};
    let actualTotal = 0;
    for (const a of activities) {
      if (!isActiveOn(a.currentStart, a.currentFinish, date)) continue;
      const key = groupOf(a);
      actualByGroup[key] = (actualByGroup[key] ?? 0) + a.currentHeadcount;
      actualTotal += a.currentHeadcount;
    }
    return { date, planned, actualByGroup, actualTotal };
  });
}

export interface GroupHeadcount {
  key: string;
  planned: number;
  current: number;
  variance: number;
}

/** Planned vs current headcount per group on `date`, in the given order. */
export function headcountByGroup(
  activities: readonly Activity[],
  date: IsoDate,
  groupOf: (activity: Activity) => string,
  order: readonly string[],
): GroupHeadcount[] {
  return order
    .map((key) => {
      const list = activities.filter((a) => groupOf(a) === key);
      const planned = plannedHeadcountOn(list, date);
      const current = currentHeadcountOn(list, date);
      return { key, planned, current, variance: current - planned };
    });
}
