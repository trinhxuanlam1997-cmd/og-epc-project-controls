import { CRITICAL_FLOAT_THRESHOLD_DAYS, type ActivitySnapshot } from "@/lib/domain/activity-snapshot";
import type { ConstraintStatus } from "@/lib/domain/constraints";
import type { Health } from "@/lib/domain/kpis";
import type { MilestoneStatus } from "@/lib/domain/milestones";

export const MILESTONE_HEALTH: Record<MilestoneStatus, Health> = {
  Achieved: "good",
  "Achieved Late": "warning",
  "On Track": "good",
  Delayed: "critical",
};

export const CONSTRAINT_HEALTH: Record<ConstraintStatus, Health> = {
  "Not Raised": "neutral",
  Open: "warning",
  Overdue: "critical",
  Closed: "good",
};

export function floatHealth(totalFloat: number): Health {
  if (totalFloat <= CRITICAL_FLOAT_THRESHOLD_DAYS) return "critical";
  if (totalFloat <= 10) return "warning";
  return "good";
}

export function activityHealth(s: ActivitySnapshot): Health {
  if (s.status === "Completed") return s.finishVarianceDays > 0 ? "warning" : "good";
  if (s.isCritical) return "critical";
  return s.variance < -3 ? "warning" : "good";
}
