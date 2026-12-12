/**
 * Baseline vs current comparison, delay analysis, schedule version comparison and reconciliation
 * of the website CPM with the imported P6 values. Variances are in working days of the activity
 * calendar (+ = later / longer).
 */
import { compareDates } from "../dates";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import type { CpmActivityResult, CpmResult } from "./cpm";
import { finishPoint, workBetween, type WorkCalendar } from "./work-calendar";

// ---------------------------------------------------------------------------------------------
// Baseline vs current
// ---------------------------------------------------------------------------------------------
export interface VarianceInput {
  activityId: string;
  name: string;
  type: ActivityType;
  status: ActivityStatus;
  calendar: WorkCalendar;
  baselineStart: IsoDate | null;
  baselineFinish: IsoDate | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  baselineTotalFloat: number | null;
  currentTotalFloat: number | null;
}

export interface VarianceRow extends Omit<VarianceInput, "calendar"> {
  startVariance: number | null;
  finishVariance: number | null;
  baselineDuration: number | null;
  currentDuration: number | null;
  durationVariance: number | null;
  floatVariation: number | null;
  isMilestone: boolean;
}

export function baselineVariance(rows: readonly VarianceInput[]): VarianceRow[] {
  return rows.map((r) => {
    const cal = r.calendar;
    const dur = (s: IsoDate | null, f: IsoDate | null) => (s && f && compareDates(f, s) >= 0 ? workBetween(cal, s, finishPoint(f)) : null);
    const baselineDuration = dur(r.baselineStart, r.baselineFinish);
    const currentDuration = dur(r.currentStart, r.currentFinish);
    const { calendar: _c, ...rest } = r;
    void _c;
    return {
      ...rest,
      startVariance: r.baselineStart && r.currentStart ? workBetween(cal, r.baselineStart, r.currentStart) : null,
      finishVariance: r.baselineFinish && r.currentFinish ? workBetween(cal, finishPoint(r.baselineFinish), finishPoint(r.currentFinish)) : null,
      baselineDuration,
      currentDuration,
      durationVariance: baselineDuration !== null && currentDuration !== null ? currentDuration - baselineDuration : null,
      floatVariation: r.baselineTotalFloat !== null && r.currentTotalFloat !== null ? r.currentTotalFloat - r.baselineTotalFloat : null,
      isMilestone: r.type === "START_MILESTONE" || r.type === "FINISH_MILESTONE",
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Driving path tracing and delay analysis
// ---------------------------------------------------------------------------------------------

/** Driving predecessors of an activity back to the data date / completed work (root first). */
export function drivingPath(result: Extract<CpmResult, { ok: true }>, activityId: string, limit = 200): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = activityId;
  while (current && !seen.has(current) && path.length < limit) {
    seen.add(current);
    path.push(current);
    const a: CpmActivityResult | undefined = result.activities.get(current);
    const next = a?.drivers.find((d) => d.from !== "DATA_DATE");
    current = next && result.activities.get(next.from)?.scheduled ? next.from : undefined;
  }
  return path.reverse();
}

export interface DelayInput {
  activityId: string;
  name: string;
  type: ActivityType;
  status: ActivityStatus;
  calendar: WorkCalendar;
  baselineFinish: IsoDate | null;
  remainingDuration: number | null;
}

export interface DelayAnalysis {
  delayed: Array<{ activityId: string; name: string; baselineFinish: IsoDate; forecastFinish: IsoDate; delayDays: number; totalFloat: number | null; drivingPath: string[] }>;
  negativeFloat: Array<{ activityId: string; name: string; totalFloat: number }>;
  criticalMilestones: Array<{ activityId: string; name: string; forecastFinish: IsoDate | null; baselineFinish: IsoDate | null; delayDays: number | null; totalFloat: number | null }>;
  /** Activities on the longest path that have not finished (they drive the project finish). */
  drivers: Array<{ activityId: string; name: string; earlyStart: IsoDate | null; earlyFinish: IsoDate | null; totalFloat: number | null }>;
  /** Unfinished critical / near-critical work with the most remaining duration: candidates to review. */
  recoveryCandidates: Array<{ activityId: string; name: string; remainingDuration: number; totalFloat: number | null; onLongestPath: boolean }>;
}

export function analyseDelays(result: Extract<CpmResult, { ok: true }>, inputs: readonly DelayInput[]): DelayAnalysis {
  const byId = new Map(inputs.map((i) => [i.activityId, i]));
  const delayed: DelayAnalysis["delayed"] = [];
  const criticalMilestones: DelayAnalysis["criticalMilestones"] = [];
  for (const i of inputs) {
    const r = result.activities.get(i.activityId);
    if (!r?.scheduled || !r.earlyFinish) continue;
    const delay = i.baselineFinish ? workBetween(i.calendar, finishPoint(i.baselineFinish), finishPoint(r.earlyFinish)) : null;
    if (delay !== null && delay > 0) {
      delayed.push({ activityId: i.activityId, name: i.name, baselineFinish: i.baselineFinish!, forecastFinish: r.earlyFinish, delayDays: delay, totalFloat: r.totalFloat, drivingPath: drivingPath(result, i.activityId) });
    }
    if ((i.type === "FINISH_MILESTONE" || i.type === "START_MILESTONE") && (r.isCritical || (delay ?? 0) > 0 || (r.totalFloat ?? 1) < 0)) {
      criticalMilestones.push({ activityId: i.activityId, name: i.name, forecastFinish: r.earlyFinish, baselineFinish: i.baselineFinish, delayDays: delay, totalFloat: r.totalFloat });
    }
  }
  delayed.sort((a, b) => b.delayDays - a.delayDays || a.activityId.localeCompare(b.activityId));
  const name = (id: string) => byId.get(id)?.name ?? id;
  return {
    delayed,
    negativeFloat: [...result.activities.values()]
      .filter((r) => r.scheduled && r.totalFloat !== null && r.totalFloat < 0)
      .map((r) => ({ activityId: r.id, name: name(r.id), totalFloat: r.totalFloat! }))
      .sort((a, b) => a.totalFloat - b.totalFloat),
    criticalMilestones,
    drivers: result.longestPath.map((id) => {
      const r = result.activities.get(id)!;
      return { activityId: id, name: name(id), earlyStart: r.earlyStart, earlyFinish: r.earlyFinish, totalFloat: r.totalFloat };
    }),
    recoveryCandidates: [...result.activities.values()]
      .filter((r) => r.scheduled && (r.isCritical || r.isNearCritical) && (byId.get(r.id)?.remainingDuration ?? 0) > 0)
      .map((r) => ({ activityId: r.id, name: name(r.id), remainingDuration: byId.get(r.id)!.remainingDuration!, totalFloat: r.totalFloat, onLongestPath: r.onLongestPath }))
      .sort((a, b) => Number(b.onLongestPath) - Number(a.onLongestPath) || b.remainingDuration - a.remainingDuration)
      .slice(0, 25),
  };
}

// ---------------------------------------------------------------------------------------------
// Schedule version comparison
// ---------------------------------------------------------------------------------------------
export interface VersionActivity {
  activityId: string;
  name: string;
  status: ActivityStatus;
  originalDuration: number;
  remainingDuration: number | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  totalFloat: number | null;
}

export interface VersionRelationship {
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
}

export interface VersionData {
  activities: readonly VersionActivity[];
  relationships: readonly VersionRelationship[];
}

export interface VersionComparison {
  addedActivities: VersionActivity[];
  deletedActivities: VersionActivity[];
  durationChanges: Array<{ activityId: string; name: string; field: "Original Duration" | "Remaining Duration"; from: number | null; to: number | null }>;
  dateChanges: Array<{ activityId: string; name: string; field: "Start" | "Finish"; from: IsoDate | null; to: IsoDate | null; days: number | null }>;
  floatChanges: Array<{ activityId: string; name: string; from: number | null; to: number | null; change: number | null }>;
  addedRelationships: VersionRelationship[];
  deletedRelationships: VersionRelationship[];
  modifiedRelationships: Array<{ from: VersionRelationship; to: VersionRelationship }>;
}

const relKey = (r: VersionRelationship) => `${r.predecessor}\u0000${r.successor}`;

export function compareVersions(from: VersionData, to: VersionData): VersionComparison {
  const a = new Map(from.activities.map((x) => [x.activityId, x]));
  const b = new Map(to.activities.map((x) => [x.activityId, x]));
  const out: VersionComparison = {
    addedActivities: to.activities.filter((x) => !a.has(x.activityId)),
    deletedActivities: from.activities.filter((x) => !b.has(x.activityId)),
    durationChanges: [],
    dateChanges: [],
    floatChanges: [],
    addedRelationships: [],
    deletedRelationships: [],
    modifiedRelationships: [],
  };
  const daysBetween = (x: IsoDate | null, y: IsoDate | null) => (x && y ? Math.round((Date.parse(y) - Date.parse(x)) / 86_400_000) : null);
  for (const [id, o] of a) {
    const n = b.get(id);
    if (!n) continue;
    if (o.originalDuration !== n.originalDuration) out.durationChanges.push({ activityId: id, name: n.name, field: "Original Duration", from: o.originalDuration, to: n.originalDuration });
    if ((o.remainingDuration ?? null) !== (n.remainingDuration ?? null)) out.durationChanges.push({ activityId: id, name: n.name, field: "Remaining Duration", from: o.remainingDuration, to: n.remainingDuration });
    if (o.currentStart !== n.currentStart) out.dateChanges.push({ activityId: id, name: n.name, field: "Start", from: o.currentStart, to: n.currentStart, days: daysBetween(o.currentStart, n.currentStart) });
    if (o.currentFinish !== n.currentFinish) out.dateChanges.push({ activityId: id, name: n.name, field: "Finish", from: o.currentFinish, to: n.currentFinish, days: daysBetween(o.currentFinish, n.currentFinish) });
    if ((o.totalFloat ?? null) !== (n.totalFloat ?? null)) out.floatChanges.push({ activityId: id, name: n.name, from: o.totalFloat, to: n.totalFloat, change: o.totalFloat !== null && n.totalFloat !== null ? n.totalFloat - o.totalFloat : null });
  }
  const ra = new Map(from.relationships.map((r) => [relKey(r), r]));
  const rb = new Map(to.relationships.map((r) => [relKey(r), r]));
  for (const [k, r] of rb) {
    const old = ra.get(k);
    if (!old) out.addedRelationships.push(r);
    else if (old.type !== r.type || old.lag !== r.lag) out.modifiedRelationships.push({ from: old, to: r });
  }
  for (const [k, r] of ra) if (!rb.has(k)) out.deletedRelationships.push(r);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Reconciliation with the imported P6 values
// ---------------------------------------------------------------------------------------------
export interface P6Values {
  activityId: string;
  status: ActivityStatus;
  earlyStart: IsoDate | null;
  earlyFinish: IsoDate | null;
  lateStart: IsoDate | null;
  lateFinish: IsoDate | null;
  totalFloat: number | null;
  freeFloat: number | null;
}

export type ReconciledField = "earlyStart" | "earlyFinish" | "lateStart" | "lateFinish" | "totalFloat" | "freeFloat";
export const RECONCILED_FIELDS: ReadonlyArray<{ key: ReconciledField; label: string }> = [
  { key: "earlyStart", label: "Early Start" },
  { key: "earlyFinish", label: "Early Finish" },
  { key: "lateStart", label: "Late Start" },
  { key: "lateFinish", label: "Late Finish" },
  { key: "totalFloat", label: "Total Float" },
  { key: "freeFloat", label: "Free Float" },
];

export interface Reconciliation {
  /** Unfinished activities with at least one P6 value to compare. */
  compared: number;
  perField: Record<ReconciledField, { compared: number; matched: number }>;
  differences: Array<{ activityId: string; field: ReconciledField; p6: string | number | null; website: string | number | null }>;
  allMatched: boolean;
}

/**
 * Compares unfinished activities. For an in-progress activity, P6 exports show either the actual
 * start or the remaining early / late start in the start columns (depends on the layout): both are
 * accepted.
 */
export function reconcileWithP6(result: Extract<CpmResult, { ok: true }>, p6: readonly P6Values[]): Reconciliation {
  const perField = Object.fromEntries(RECONCILED_FIELDS.map((f) => [f.key, { compared: 0, matched: 0 }])) as Reconciliation["perField"];
  const differences: Reconciliation["differences"] = [];
  let compared = 0;
  for (const p of p6) {
    const w = result.activities.get(p.activityId);
    if (!w?.scheduled || p.status === "COMPLETED") continue;
    const inProgress = p.status === "IN_PROGRESS";
    const alternatives: Partial<Record<ReconciledField, Array<string | number | null>>> = inProgress
      ? { earlyStart: [w.remainingStart, w.earlyStart], lateStart: [w.lateStart, w.earlyStart] }
      : {};
    const website: Record<ReconciledField, string | number | null> = {
      earlyStart: inProgress ? w.remainingStart : w.earlyStart,
      earlyFinish: w.earlyFinish,
      lateStart: w.lateStart,
      lateFinish: w.lateFinish,
      totalFloat: w.totalFloat,
      freeFloat: w.freeFloat,
    };
    let any = false;
    for (const { key } of RECONCILED_FIELDS) {
      const pv = p[key];
      if (pv === null) continue;
      any = true;
      perField[key].compared++;
      const wv = website[key];
      const same = typeof pv === "number" ? wv !== null && Math.abs(Number(wv) - pv) < 0.5 : (alternatives[key] ?? [wv]).includes(pv);
      if (same) perField[key].matched++;
      else differences.push({ activityId: p.activityId, field: key, p6: pv, website: wv });
    }
    if (any) compared++;
  }
  return { compared, perField, differences, allMatched: compared > 0 && differences.length === 0 };
}
