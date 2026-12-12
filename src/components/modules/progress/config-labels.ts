/** Display labels of weighting configuration options. */
import type { WeightingConfig } from "@/lib/domain/progress-engine/types";

export const ACTIVITY_METHOD_LABEL: Record<WeightingConfig["activityWeightMethod"], string> = {
  BUDGET_MANHOURS: "Budgeted manhours",
  EQUAL: "Equal weight per activity",
  MANUAL: "Manual activity weights (%)",
};
export const GROUP_DIMENSION_LABEL: Record<WeightingConfig["groupDimension"], string> = {
  NONE: "No grouping (whole project)",
  PHASE: "Phase (E / P / C / Pre-comm / Comm)",
  WBS: "WBS level",
  DISCIPLINE: "Discipline",
  AREA: "Area",
  SYSTEM: "System",
};
export const GROUP_METHOD_LABEL: Record<WeightingConfig["groupWeightMethod"], string> = {
  DERIVED: "Derived from activity weights",
  MANUAL: "Manual group weights (%)",
};
export const BASIS_LABEL: Record<WeightingConfig["actualProgressBasis"], string> = {
  PHYSICAL: "Physical % Complete",
  DURATION: "Duration % Complete",
};
export const PLANNED_METHOD_LABEL: Record<WeightingConfig["plannedProgressMethod"], string> = {
  LINEAR_CALENDAR_DAYS: "Straight line – calendar days",
  LINEAR_WORKING_DAYS: "Straight line – working days (activity calendar)",
};
export const DATES_SOURCE_LABEL: Record<WeightingConfig["plannedDatesSource"], string> = {
  ACTIVE_BASELINE: "Active baseline",
  ACTIVITY_BL_DATES: "BL Start / BL Finish of the activities",
};

export function describeConfig(c: WeightingConfig): string {
  const group =
    c.groupDimension === "NONE"
      ? "no grouping"
      : `grouped by ${c.groupDimension === "WBS" ? `WBS level ${c.groupWbsLevel}` : c.groupDimension.toLowerCase()} (${c.groupWeightMethod === "MANUAL" ? "manual group %" : "derived"})`;
  return `Activity weight: ${ACTIVITY_METHOD_LABEL[c.activityWeightMethod]}, ${group} · Actual % = ${BASIS_LABEL[c.actualProgressBasis]} · Planned % = ${PLANNED_METHOD_LABEL[c.plannedProgressMethod]} from ${DATES_SOURCE_LABEL[c.plannedDatesSource]}.`;
}
