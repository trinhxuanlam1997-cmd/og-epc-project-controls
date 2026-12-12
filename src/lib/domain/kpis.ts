import type { IsoDate, ProjectDataset } from "@/lib/types/project";
import { snapshotActivity } from "./activity-snapshot";
import { constraintStatusAt } from "./constraints";
import { currentHeadcountOn, plannedHeadcountOn } from "./manpower";
import { countDelayedMilestones } from "./milestones";
import { progressPerformanceIndex, scheduleVariance, weightedPercent } from "./progress";

export type Health = "good" | "warning" | "critical" | "neutral";

/** Thresholds used to colour KPIs. Kept in one place so they can become project settings later. */
export const KPI_THRESHOLDS = {
  /** Schedule variance (percentage points): >= 0 good, >= warning floor → warning, else critical. */
  scheduleVarianceWarningFloor: -3,
  /** PPI: >= good → good, >= warning → warning, else critical. */
  ppiGood: 0.98,
  ppiWarning: 0.9,
} as const;

export interface ExecutiveKpis {
  reportingDate: IsoDate;
  plannedProgress: number;
  actualProgress: number;
  scheduleVariance: number;
  ppi: number | null;
  totalActivities: number;
  completedActivities: number;
  inProgressActivities: number;
  criticalActivities: number;
  totalMilestones: number;
  delayedMilestones: number;
  totalManpower: number;
  plannedManpower: number;
  openConstraints: number;
  overdueConstraints: number;
}

export function computeExecutiveKpis(dataset: ProjectDataset, reportingDate: IsoDate): ExecutiveKpis {
  const snapshots = dataset.activities.map((a) => snapshotActivity(a, reportingDate));
  const plannedProgress = weightedPercent(
    snapshots.map((s) => ({ weight: s.activity.budgetManhours, percent: s.plannedPercent })),
  );
  const actualProgress = weightedPercent(
    snapshots.map((s) => ({ weight: s.activity.budgetManhours, percent: s.actualPercent })),
  );
  const constraintStatuses = dataset.constraints.map((c) => constraintStatusAt(c, reportingDate));

  return {
    reportingDate,
    plannedProgress,
    actualProgress,
    scheduleVariance: scheduleVariance(plannedProgress, actualProgress),
    ppi: progressPerformanceIndex(plannedProgress, actualProgress),
    totalActivities: snapshots.length,
    completedActivities: snapshots.filter((s) => s.status === "Completed").length,
    inProgressActivities: snapshots.filter((s) => s.status === "In Progress").length,
    criticalActivities: snapshots.filter((s) => s.isCritical).length,
    totalMilestones: dataset.milestones.length,
    delayedMilestones: countDelayedMilestones(dataset.milestones, reportingDate),
    totalManpower: currentHeadcountOn(dataset.activities, reportingDate),
    plannedManpower: plannedHeadcountOn(dataset.activities, reportingDate),
    openConstraints: constraintStatuses.filter((s) => s === "Open" || s === "Overdue").length,
    overdueConstraints: constraintStatuses.filter((s) => s === "Overdue").length,
  };
}

export function scheduleVarianceHealth(variance: number): Health {
  if (variance >= 0) return "good";
  if (variance >= KPI_THRESHOLDS.scheduleVarianceWarningFloor) return "warning";
  return "critical";
}

export function ppiHealth(ppi: number | null): Health {
  if (ppi === null) return "neutral";
  if (ppi >= KPI_THRESHOLDS.ppiGood) return "good";
  if (ppi >= KPI_THRESHOLDS.ppiWarning) return "warning";
  return "critical";
}

/** Health for "count of bad things" KPIs: 0 good, up to `warningMax` warning, above critical. */
export function countHealth(count: number, warningMax: number): Health {
  if (count <= 0) return "good";
  if (count <= warningMax) return "warning";
  return "critical";
}
