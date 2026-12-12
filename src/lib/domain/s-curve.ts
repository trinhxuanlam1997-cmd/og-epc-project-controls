import type { Activity, IsoDate } from "@/lib/types/project";
import { currentPercentAt, plannedPercentAt } from "./activity-snapshot";
import { compareDates } from "./dates";
import { weightedPercent } from "./progress";

export interface SCurvePoint {
  date: IsoDate;
  /** Cumulative planned (baseline) progress, %. */
  planned: number;
  /** Cumulative actual progress, %; null after the reporting date. */
  actual: number | null;
  /** Cumulative forecast progress, %; null before the reporting date. */
  forecast: number | null;
}

/** Weighted cumulative progress of activities at `date` using the given percent function. */
export function cumulativeProgressAt(
  activities: readonly Activity[],
  date: IsoDate,
  percentAt: (activity: Activity, date: IsoDate) => number,
): number {
  return weightedPercent(
    activities.map((a) => ({ weight: a.budgetManhours, percent: percentAt(a, date) })),
  );
}

/**
 * Builds a cumulative S-curve over `dates`.
 * Actual is shown up to and including the reporting date, forecast from the reporting date onwards
 * (both share the reporting-date point so the lines connect).
 */
export function buildSCurve(
  activities: readonly Activity[],
  dates: readonly IsoDate[],
  reportingDate: IsoDate,
): SCurvePoint[] {
  return dates.map((date) => {
    const cmp = compareDates(date, reportingDate);
    const current = cumulativeProgressAt(activities, date, currentPercentAt);
    return {
      date,
      planned: cumulativeProgressAt(activities, date, plannedPercentAt),
      actual: cmp <= 0 ? current : null,
      forecast: cmp >= 0 ? current : null,
    };
  });
}
