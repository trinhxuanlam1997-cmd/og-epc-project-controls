import type { IsoDate, Milestone } from "@/lib/types/project";
import { compareDates, diffDays } from "./dates";

export type MilestoneStatus = "Achieved" | "Achieved Late" | "On Track" | "Delayed";

export interface MilestoneSnapshot {
  milestone: Milestone;
  status: MilestoneStatus;
  /** Current date − baseline date in days (positive = late). */
  varianceDays: number;
  /** Actual date if achieved by the reporting date, else null. */
  actualDate: IsoDate | null;
  /** Forecast date if not yet achieved, else null. */
  forecastDate: IsoDate | null;
}

/**
 * Milestone status at the reporting date:
 * - Achieved / Achieved Late: current date on or before the reporting date.
 * - Delayed: not achieved and either the baseline date has passed or the forecast is later than baseline.
 * - On Track: not achieved and forecast on or before baseline.
 */
export function snapshotMilestone(milestone: Milestone, reportingDate: IsoDate): MilestoneSnapshot {
  const varianceDays = diffDays(milestone.baselineDate, milestone.currentDate);
  const achieved = compareDates(milestone.currentDate, reportingDate) <= 0;

  let status: MilestoneStatus;
  if (achieved) {
    status = varianceDays > 0 ? "Achieved Late" : "Achieved";
  } else if (compareDates(reportingDate, milestone.baselineDate) > 0 || varianceDays > 0) {
    status = "Delayed";
  } else {
    status = "On Track";
  }

  return {
    milestone,
    status,
    varianceDays,
    actualDate: achieved ? milestone.currentDate : null,
    forecastDate: achieved ? null : milestone.currentDate,
  };
}

export function countDelayedMilestones(milestones: readonly Milestone[], reportingDate: IsoDate): number {
  return milestones.filter((m) => snapshotMilestone(m, reportingDate).status === "Delayed").length;
}
