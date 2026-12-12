/** Report calculations on imported schedule data: critical activity selection and milestone status. */
import type { IsoDate } from "@/lib/types/project";
import { compareDates, diffDays } from "./dates";

export interface CriticalCandidate {
  activityId: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  totalFloat: number | null;
  criticalFlagP6: boolean;
  earlyStart: IsoDate | null;
  currentStart: IsoDate | null;
}

export type CriticalReason = "NEGATIVE_FLOAT" | "ZERO_FLOAT" | "FLOAT_AT_THRESHOLD" | "P6_CRITICAL_FLAG";

export const CRITICAL_REASON_LABEL: Record<CriticalReason, string> = {
  NEGATIVE_FLOAT: "Negative total float",
  ZERO_FLOAT: "Zero total float",
  FLOAT_AT_THRESHOLD: "Total float within critical threshold",
  P6_CRITICAL_FLAG: "Critical flag from P6",
};

/**
 * Remaining (not completed) activities that are critical: total float ≤ threshold, or flagged
 * critical by P6. Sorted by total float (most negative first), then start date.
 * The P6 flag is a source field; the network critical path is calculated in Phase 6.
 */
export function selectCriticalActivities<T extends CriticalCandidate>(
  activities: readonly T[],
  thresholdDays = 0,
): Array<T & { reasons: CriticalReason[] }> {
  const out: Array<T & { reasons: CriticalReason[] }> = [];
  for (const a of activities) {
    if (a.status === "COMPLETED") continue;
    const reasons: CriticalReason[] = [];
    if (a.totalFloat !== null) {
      if (a.totalFloat < 0) reasons.push("NEGATIVE_FLOAT");
      else if (a.totalFloat === 0) reasons.push("ZERO_FLOAT");
      else if (a.totalFloat <= thresholdDays) reasons.push("FLOAT_AT_THRESHOLD");
    }
    if (a.criticalFlagP6) reasons.push("P6_CRITICAL_FLAG");
    if (reasons.length) out.push({ ...a, reasons });
  }
  const start = (a: CriticalCandidate) => a.earlyStart ?? a.currentStart ?? "9999-12-31";
  return out.sort(
    (a, b) =>
      (a.totalFloat ?? Number.POSITIVE_INFINITY) - (b.totalFloat ?? Number.POSITIVE_INFINITY) ||
      compareDates(start(a), start(b)) ||
      a.activityId.localeCompare(b.activityId),
  );
}

export interface MilestoneDates {
  baselineDate: IsoDate;
  scheduledDate: IsoDate | null;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
}

export type MilestoneReportStatus = "ACHIEVED" | "ACHIEVED_LATE" | "OVERDUE" | "DELAYED" | "ON_TRACK" | "NO_FORECAST";

export const MILESTONE_STATUS_LABEL: Record<MilestoneReportStatus, string> = {
  ACHIEVED: "Achieved",
  ACHIEVED_LATE: "Achieved late",
  OVERDUE: "Overdue",
  DELAYED: "Forecast delayed",
  ON_TRACK: "On track",
  NO_FORECAST: "No forecast",
};

export interface MilestoneEvaluation {
  status: MilestoneReportStatus;
  /** Date used for the comparison: actual, else forecast, else scheduled. */
  comparisonDate: IsoDate | null;
  /** Calendar days late (+) or early (−) against the baseline. */
  varianceDays: number | null;
}

export function evaluateMilestone(m: MilestoneDates, dataDate: IsoDate): MilestoneEvaluation {
  if (m.actualDate) {
    const variance = diffDays(m.baselineDate, m.actualDate);
    return { status: variance > 0 ? "ACHIEVED_LATE" : "ACHIEVED", comparisonDate: m.actualDate, varianceDays: variance };
  }
  const forecast = m.forecastDate ?? m.scheduledDate;
  if (!forecast) return { status: "NO_FORECAST", comparisonDate: null, varianceDays: null };
  const variance = diffDays(m.baselineDate, forecast);
  if (compareDates(forecast, dataDate) < 0) return { status: "OVERDUE", comparisonDate: forecast, varianceDays: variance };
  return { status: variance > 0 ? "DELAYED" : "ON_TRACK", comparisonDate: forecast, varianceDays: variance };
}
