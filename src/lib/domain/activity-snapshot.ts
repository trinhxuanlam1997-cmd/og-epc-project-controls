import type { Activity, IsoDate } from "@/lib/types/project";
import { compareDates, diffDays } from "./dates";
import { linearPercentAt, progressPerformanceIndex, scheduleVariance } from "./progress";

/** Activities with total float at or below this value (days) are critical. */
export const CRITICAL_FLOAT_THRESHOLD_DAYS = 0;

export type ActivityStatus = "Not Started" | "In Progress" | "Completed";

export interface ActivitySnapshot {
  activity: Activity;
  reportingDate: IsoDate;
  plannedPercent: number;
  /** Actual percent complete as of the reporting date (linear progress model). */
  actualPercent: number;
  variance: number;
  ppi: number | null;
  status: ActivityStatus;
  /** Current finish − baseline finish, in days (positive = late). */
  finishVarianceDays: number;
  /** Current total float = baseline float − finish slippage. */
  totalFloat: number;
  isCritical: boolean;
}

/**
 * Current total float, approximated as baseline float minus finish slippage.
 * Full CPM-based float is computed from logic in a later phase.
 */
export function currentTotalFloat(activity: Activity): number {
  return activity.baselineTotalFloat - diffDays(activity.plannedFinish, activity.currentFinish);
}

export function activityStatusAt(activity: Activity, date: IsoDate): ActivityStatus {
  if (compareDates(date, activity.currentFinish) >= 0) return "Completed";
  if (compareDates(date, activity.currentStart) > 0) return "In Progress";
  return "Not Started";
}

/** Planned (baseline) percent complete at `date`. */
export function plannedPercentAt(activity: Activity, date: IsoDate): number {
  return linearPercentAt(activity.plannedStart, activity.plannedFinish, date);
}

/** Current-schedule percent complete at `date` (actual up to the data date, forecast afterwards). */
export function currentPercentAt(activity: Activity, date: IsoDate): number {
  return linearPercentAt(activity.currentStart, activity.currentFinish, date);
}

export function snapshotActivity(activity: Activity, reportingDate: IsoDate): ActivitySnapshot {
  const plannedPercent = plannedPercentAt(activity, reportingDate);
  const actualPercent = currentPercentAt(activity, reportingDate);
  const status = activityStatusAt(activity, reportingDate);
  const totalFloat = currentTotalFloat(activity);
  return {
    activity,
    reportingDate,
    plannedPercent,
    actualPercent,
    variance: scheduleVariance(plannedPercent, actualPercent),
    ppi: progressPerformanceIndex(plannedPercent, actualPercent),
    status,
    finishVarianceDays: diffDays(activity.plannedFinish, activity.currentFinish),
    totalFloat,
    isCritical: status !== "Completed" && totalFloat <= CRITICAL_FLOAT_THRESHOLD_DAYS,
  };
}
