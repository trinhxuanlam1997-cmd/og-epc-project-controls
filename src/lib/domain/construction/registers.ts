/** Workfront readiness, manpower shortage, constraint criticality and recovery tracking. */
import { compareDates, diffDays } from "../dates";
import type { ReadinessStatus, WorkfrontCondition } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export const WORKFRONT_CONDITIONS: ReadonlyArray<{ key: WorkfrontCondition; label: string }> = [
  { key: "IFC_DRAWING", label: "IFC Drawing" },
  { key: "MATERIAL", label: "Material Availability" },
  { key: "WORK_PERMIT", label: "Work Permit" },
  { key: "SCAFFOLDING", label: "Scaffolding" },
  { key: "EQUIPMENT", label: "Equipment Availability" },
  { key: "HSE_CLEARANCE", label: "HSE Clearance" },
  { key: "ACCESS", label: "Construction Access" },
  { key: "INTERFACE", label: "Interface Clearance" },
];

// ---------------------------------------------------------------------------------------------
// Workfront readiness
// ---------------------------------------------------------------------------------------------
export interface ReadinessCheck {
  condition: WorkfrontCondition;
  status: ReadinessStatus;
}

export type ActivityReadiness = "READY" | "NOT_READY" | "NOT_ASSESSED";

export interface ReadinessResult {
  status: ActivityReadiness;
  applicable: number;
  ready: number;
  /** Conditions not ready or not assessed (missing check). */
  blocking: WorkfrontCondition[];
  percentReady: number | null;
}

/**
 * An activity is READY only when all eight conditions are assessed and each one is READY or not
 * applicable. Missing assessments are reported as blocking (never assumed ready).
 */
export function activityReadiness(checks: readonly ReadinessCheck[]): ReadinessResult {
  if (checks.length === 0) return { status: "NOT_ASSESSED", applicable: 0, ready: 0, blocking: WORKFRONT_CONDITIONS.map((c) => c.key), percentReady: null };
  const byCondition = new Map(checks.map((c) => [c.condition, c.status]));
  const blocking: WorkfrontCondition[] = [];
  let applicable = 0;
  let ready = 0;
  for (const { key } of WORKFRONT_CONDITIONS) {
    const s = byCondition.get(key);
    if (s === "NOT_APPLICABLE") continue;
    applicable++;
    if (s === "READY") ready++;
    else blocking.push(key);
  }
  return { status: blocking.length === 0 ? "READY" : "NOT_READY", applicable, ready, blocking, percentReady: applicable ? (ready / applicable) * 100 : 100 };
}

// ---------------------------------------------------------------------------------------------
// Manpower
// ---------------------------------------------------------------------------------------------
export interface ManpowerRow {
  planned: number;
  actual: number | null;
  required: number | null;
  overtimeHours: number | null;
}

/** Shortage = (required, else planned) − actual, never negative; null without actual. */
export function manpowerShortage(r: ManpowerRow): number | null {
  if (r.actual === null) return null;
  return Math.max(0, (r.required ?? r.planned) - r.actual);
}

export interface ManpowerGroupTotals {
  key: string;
  label: string;
  planned: number;
  actual: number;
  required: number;
  shortage: number;
  overtimeHours: number;
}

export function totalsByGroup<T extends ManpowerRow>(rows: readonly T[], keyOf: (r: T) => { key: string; label: string }): ManpowerGroupTotals[] {
  const out = new Map<string, ManpowerGroupTotals>();
  for (const r of rows) {
    const g = keyOf(r);
    const t = out.get(g.key) ?? { key: g.key, label: g.label, planned: 0, actual: 0, required: 0, shortage: 0, overtimeHours: 0 };
    t.planned += r.planned;
    t.actual += r.actual ?? 0;
    t.required += r.required ?? r.planned;
    t.shortage += manpowerShortage(r) ?? 0;
    t.overtimeHours += r.overtimeHours ?? 0;
    out.set(g.key, t);
  }
  return [...out.values()].sort((a, b) => b.actual - a.actual || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------------------------
// Constraints
// ---------------------------------------------------------------------------------------------
export type ScheduleCriticality = "CRITICAL" | "NEAR_CRITICAL" | "NON_CRITICAL" | "UNKNOWN";

/**
 * Schedule criticality of a constraint from the total float of its impacted (unfinished)
 * activities: the smallest float decides. Unknown when no impacted activity has a float.
 */
export function constraintScheduleCriticality(impactedFloats: ReadonlyArray<number | null>, criticalDays: number, nearDays: number): { criticality: ScheduleCriticality; minFloat: number | null } {
  const floats = impactedFloats.filter((f): f is number => f !== null);
  if (floats.length === 0) return { criticality: "UNKNOWN", minFloat: null };
  const minFloat = Math.min(...floats);
  return { criticality: minFloat <= criticalDays ? "CRITICAL" : minFloat <= nearDays ? "NEAR_CRITICAL" : "NON_CRITICAL", minFloat };
}

export interface ConstraintDates {
  status: "OPEN" | "IN_PROGRESS" | "CLOSED" | "CANCELLED";
  identifiedDate: IsoDate;
  requiredDate: IsoDate;
  targetClearanceDate: IsoDate | null;
  actualClearanceDate: IsoDate | null;
}

export interface ConstraintTiming {
  open: boolean;
  /** Open and the required date has passed. */
  overdue: boolean;
  /** Target clearance after the required date (the commitment will not meet the need). */
  targetLate: boolean;
  ageDays: number;
  daysToRequired: number;
}

export function constraintTiming(c: ConstraintDates, dataDate: IsoDate): ConstraintTiming {
  const open = c.status === "OPEN" || c.status === "IN_PROGRESS";
  const end = open ? dataDate : (c.actualClearanceDate ?? dataDate);
  return {
    open,
    overdue: open && compareDates(c.requiredDate, dataDate) < 0,
    targetLate: open && c.targetClearanceDate !== null && compareDates(c.targetClearanceDate, c.requiredDate) > 0,
    ageDays: Math.max(0, diffDays(c.identifiedDate, end)),
    daysToRequired: diffDays(dataDate, c.requiredDate),
  };
}

// ---------------------------------------------------------------------------------------------
// Recovery plan
// ---------------------------------------------------------------------------------------------
export interface RecoveryInput {
  status: "PROPOSED" | "APPROVED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  originalFinish: IsoDate;
  revisedFinish: IsoDate;
  dueDate: IsoDate | null;
  /** Current forecast finish of the recovered activity (website CPM or P6). */
  currentForecastFinish: IsoDate | null;
}

export interface RecoveryTracking {
  /** Calendar days gained by the plan: original − revised (+ = recovery). */
  plannedRecoveryDays: number;
  /** Calendar days the current forecast is still behind the revised finish (+ = behind). */
  gapToRevisedDays: number | null;
  onTrack: boolean | null;
  overdue: boolean;
}

export function trackRecovery(r: RecoveryInput, dataDate: IsoDate): RecoveryTracking {
  const active = r.status === "APPROVED" || r.status === "IN_PROGRESS";
  const gap = r.currentForecastFinish ? diffDays(r.revisedFinish, r.currentForecastFinish) : null;
  return {
    plannedRecoveryDays: diffDays(r.revisedFinish, r.originalFinish),
    gapToRevisedDays: gap,
    onTrack: r.status === "CANCELLED" || r.status === "PROPOSED" ? null : gap === null ? null : gap <= 0,
    overdue: active && r.dueDate !== null && compareDates(r.dueDate, dataDate) < 0,
  };
}
