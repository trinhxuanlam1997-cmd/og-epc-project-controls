/**
 * Schedule analysis of a project: website CPM, logic validation, P6 comparison / reconciliation,
 * baseline vs current, delay analysis. Imported P6 fields are never overwritten.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { runCpm, type CpmRelationshipResult, type CpmWarning } from "@/lib/domain/cpm/cpm";
import { validateLogic, type LogicValidationResult } from "@/lib/domain/cpm/logic-validation";
import { analyseDelays, baselineVariance, reconcileWithP6, type DelayAnalysis, type Reconciliation, type VarianceRow } from "@/lib/domain/cpm/schedule-review";
import { CALENDAR_24H, finishPoint, workBetween, type WorkCalendar } from "@/lib/domain/cpm/work-calendar";
import type { IsoDate } from "@/lib/types/project";
import { loadSchedule, type ScheduleActivity, type ScheduleData, type ScheduleSettings } from "./schedule-repository";

export interface AnalysisRow {
  activityId: string;
  name: string;
  wbsCode: string;
  type: ScheduleActivity["type"];
  status: ScheduleActivity["status"];
  calendarCode: string | null;
  originalDuration: number;
  remainingDuration: number | null;
  physicalPct: number;
  baselineStart: IsoDate | null;
  baselineFinish: IsoDate | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  p6: ScheduleActivity["p6"];
  website: {
    earlyStart: IsoDate | null;
    earlyFinish: IsoDate | null;
    remainingStart: IsoDate | null;
    lateStart: IsoDate | null;
    lateFinish: IsoDate | null;
    totalFloat: number | null;
    freeFloat: number | null;
    critical: boolean;
    nearCritical: boolean;
    onLongestPath: boolean;
    drivers: string[];
  } | null;
  /** Forecast finish (website early finish, else P6 current finish) later than baseline finish. */
  delayed: boolean;
  delayDays: number | null;
}

export interface ScheduleAnalysis {
  project: ScheduleData["project"];
  settings: ScheduleSettings;
  dataDate: IsoDate | null;
  calendars: Array<{ code: string; workDays: number; holidays: number }>;
  /** Null when the website CPM could not run (reason in cpmMessage). */
  cpmMessage: string | null;
  cycles: string[][];
  projectEarlyFinish: IsoDate | null;
  projectLateFinish: IsoDate | null;
  longestPath: string[];
  rows: AnalysisRow[];
  relationships: Array<CpmRelationshipResult & { valid: boolean }>;
  logic: LogicValidationResult;
  summary: {
    activities: number;
    unfinished: number;
    websiteCritical: number;
    nearCritical: number;
    negativeFloat: number;
    delayed: number;
    p6Critical: number;
    p6NegativeFloat: number;
    /** Activities where the P6 critical flag and the website flag disagree. */
    criticalFlagDifferences: number;
  };
  reconciliation: Reconciliation | null;
  equivalence: { claimed: false; statement: string; unsupported: string[] };
  delays: DelayAnalysis | null;
  variance: VarianceRow[];
  warnings: CpmWarning[];
}

function calendarFor(data: ScheduleData, code: string | null): WorkCalendar | null {
  return code ? (data.calendars.get(code) ?? null) : null;
}

export function analyseSchedule(data: ScheduleData): ScheduleAnalysis {
  const dataDate = data.project.currentDataDate;
  const projectCalendar = calendarFor(data, data.settings.defaultCalendarCode);
  const activityCal = (a: ScheduleActivity) => calendarFor(data, a.calendarCode) ?? projectCalendar ?? CALENDAR_24H;
  const logic = validateLogic(
    data.activities.map((a) => ({ id: a.activityId, type: a.type, status: a.status, actualStart: a.actualStart, actualFinish: a.actualFinish })),
    data.relationships,
    { excessiveLagDays: data.settings.excessiveLagDays },
    data.exceptions,
  );
  const ids = new Set(data.activities.map((a) => a.activityId));

  const base = {
    project: data.project,
    settings: data.settings,
    dataDate,
    calendars: [...data.calendars.values()].map((c) => ({ code: c.code, workDays: c.workWeek.length, holidays: c.holidays.size })),
    logic,
    variance: baselineVariance(
      data.activities.map((a) => ({
        activityId: a.activityId,
        name: a.name,
        type: a.type,
        status: a.status,
        calendar: activityCal(a),
        baselineStart: a.baselineStart,
        baselineFinish: a.baselineFinish,
        currentStart: a.actualStart ?? a.currentStart,
        currentFinish: a.actualFinish ?? a.currentFinish,
        baselineTotalFloat: a.baselineTotalFloat,
        currentTotalFloat: a.p6.totalFloat,
      })),
    ),
  };
  const p6Rows = (website: (a: ScheduleActivity) => AnalysisRow["website"]): AnalysisRow[] =>
    data.activities.map((a) => {
      const w = website(a);
      const forecast = w?.earlyFinish ?? a.actualFinish ?? a.currentFinish;
      const delayDays = forecast && a.baselineFinish ? workBetween(activityCal(a), finishPoint(a.baselineFinish), finishPoint(forecast)) : null;
      return {
        activityId: a.activityId,
        name: a.name,
        wbsCode: a.wbsCode,
        type: a.type,
        status: a.status,
        calendarCode: a.calendarCode,
        originalDuration: a.originalDuration,
        remainingDuration: a.remainingDuration,
        physicalPct: a.physicalPct,
        baselineStart: a.baselineStart,
        baselineFinish: a.baselineFinish,
        currentStart: a.currentStart,
        currentFinish: a.currentFinish,
        actualStart: a.actualStart,
        actualFinish: a.actualFinish,
        p6: a.p6,
        website: w,
        delayed: a.status !== "COMPLETED" && delayDays !== null && delayDays > 0,
        delayDays,
      };
    });
  const p6Summary = {
    p6Critical: data.activities.filter((a) => a.status !== "COMPLETED" && a.p6.critical).length,
    p6NegativeFloat: data.activities.filter((a) => a.status !== "COMPLETED" && (a.p6.totalFloat ?? 0) < 0).length,
  };

  if (!dataDate) {
    return {
      ...base,
      cpmMessage: "The project has no data date: the CPM cannot be calculated.",
      cycles: [],
      projectEarlyFinish: null,
      projectLateFinish: null,
      longestPath: [],
      rows: p6Rows(() => null),
      relationships: data.relationships.map((r) => ({ predecessor: r.predecessor, successor: r.successor, type: r.type, lag: r.lag, freeFloat: null, driving: false, valid: ids.has(r.predecessor) && ids.has(r.successor) })),
      summary: { activities: data.activities.length, unfinished: data.activities.filter((a) => a.status !== "COMPLETED").length, websiteCritical: 0, nearCritical: 0, negativeFloat: 0, delayed: 0, criticalFlagDifferences: 0, ...p6Summary },
      reconciliation: null,
      equivalence: { claimed: false, statement: "Not calculated.", unsupported: [] },
      delays: null,
      warnings: [],
    };
  }

  const cpm = runCpm(
    data.activities.map((a) => ({
      id: a.activityId,
      name: a.name,
      type: a.type,
      status: a.status,
      calendar: calendarFor(data, a.calendarCode),
      originalDuration: a.originalDuration,
      remainingDuration: a.remainingDuration,
      actualStart: a.actualStart,
      actualFinish: a.actualFinish,
    })),
    data.relationships.map((r) => ({ predecessor: r.predecessor, successor: r.successor, type: r.type, lag: r.lag, lagCalendar: calendarFor(data, r.lagCalendarCode) })),
    { dataDate, ...data.settings, projectCalendar },
  );

  if (!cpm.ok) {
    const rows = p6Rows(() => null);
    return {
      ...base,
      cpmMessage: `${cpm.message} Fix the loop(s) listed in Logic Validation.`,
      cycles: cpm.cycles,
      projectEarlyFinish: null,
      projectLateFinish: null,
      longestPath: [],
      rows,
      relationships: data.relationships.map((r) => ({ predecessor: r.predecessor, successor: r.successor, type: r.type, lag: r.lag, freeFloat: null, driving: false, valid: ids.has(r.predecessor) && ids.has(r.successor) })),
      summary: { activities: rows.length, unfinished: rows.filter((r) => r.status !== "COMPLETED").length, websiteCritical: 0, nearCritical: 0, negativeFloat: 0, delayed: rows.filter((r) => r.delayed).length, criticalFlagDifferences: 0, ...p6Summary },
      reconciliation: null,
      equivalence: { claimed: false, statement: "The website CPM could not be calculated (circular logic).", unsupported: [] },
      delays: null,
      warnings: cpm.warnings,
    };
  }

  const rows = p6Rows((a) => {
    const r = cpm.activities.get(a.activityId);
    if (!r || !r.scheduled) return null;
    return {
      earlyStart: r.earlyStart,
      earlyFinish: r.earlyFinish,
      remainingStart: r.remainingStart,
      lateStart: r.lateStart,
      lateFinish: r.lateFinish,
      totalFloat: r.totalFloat,
      freeFloat: r.freeFloat,
      critical: r.isCritical,
      nearCritical: r.isNearCritical,
      onLongestPath: r.onLongestPath,
      drivers: r.drivers.map((d) => d.from),
    };
  });
  const reconciliation = reconcileWithP6(
    cpm,
    data.activities.map((a) => ({ activityId: a.activityId, status: a.status, ...a.p6 })),
  );
  const unfinished = rows.filter((r) => r.status !== "COMPLETED");
  const statement = !logic.networkValid
    ? "Logic errors are open (invalid relationships): the calculated float and critical path are not reliable."
    : reconciliation.compared === 0
      ? "No P6 early / late dates or floats were imported: the website CPM cannot be reconciled with P6."
      : reconciliation.allMatched
        ? `The website CPM matches the imported P6 values of all ${reconciliation.compared} unfinished activities of this schedule. Equivalence with P6 for other schedules or scheduling options is not claimed.`
        : `The website CPM differs from the imported P6 values (${reconciliation.differences.length} difference(s) in ${reconciliation.compared} activities). The results are NOT equivalent to P6 for this schedule; review the differences and the unsupported features.`;

  return {
    ...base,
    cpmMessage: null,
    cycles: [],
    projectEarlyFinish: cpm.projectEarlyFinish,
    projectLateFinish: cpm.projectLateFinish,
    longestPath: cpm.longestPath,
    rows,
    relationships: cpm.relationships.map((r) => ({ ...r, valid: true })),
    summary: {
      activities: rows.length,
      unfinished: unfinished.length,
      websiteCritical: unfinished.filter((r) => r.website?.critical).length,
      nearCritical: unfinished.filter((r) => r.website?.nearCritical).length,
      negativeFloat: unfinished.filter((r) => (r.website?.totalFloat ?? 0) < 0).length,
      delayed: unfinished.filter((r) => r.delayed).length,
      criticalFlagDifferences: unfinished.filter((r) => r.website && r.website.critical !== r.p6.critical).length,
      ...p6Summary,
    },
    reconciliation,
    equivalence: { claimed: false, statement, unsupported: cpm.unsupported },
    delays: analyseDelays(
      cpm,
      data.activities.map((a) => ({ activityId: a.activityId, name: a.name, type: a.type, status: a.status, calendar: activityCal(a), baselineFinish: a.baselineFinish, remainingDuration: a.remainingDuration })),
    ),
    warnings: cpm.warnings,
  };
}

export async function getScheduleAnalysis(db: Database, user: AppUser, projectId: string): Promise<ScheduleAnalysis> {
  return withUserTransaction(db, user, async (tx) => analyseSchedule(await loadSchedule(tx, projectId)));
}

// ---------------------------------------------------------------------------------------------
// Settings and exceptions
// ---------------------------------------------------------------------------------------------
export class ScheduleSettingsError extends Error {}

export async function updateScheduleSettings(db: Database, user: AppUser, projectId: string, s: Omit<ScheduleSettings, "defaultCalendarCode">): Promise<void> {
  if (s.nearCriticalThresholdDays < s.criticalThresholdDays) throw new ScheduleSettingsError("The near-critical threshold must be at least the critical threshold.");
  await withUserTransaction(db, user, async (tx: Queryable) => {
    const r = await tx.query(
      `update public.project_settings set cpm_progress_mode = $2, cpm_lag_calendar = $3, cpm_total_float_mode = $4, cpm_critical_definition = $5,
         cpm_open_ended_critical = $6, cpm_must_finish_by = $7, critical_float_threshold_days = $8, near_critical_float_days = $9, excessive_lag_days = $10
       where project_id = $1`,
      [projectId, s.progressMode, s.lagCalendar, s.totalFloatMode, s.criticalDefinition, s.openEndedCritical, s.mustFinishBy, s.criticalThresholdDays, s.nearCriticalThresholdDays, s.excessiveLagDays],
    );
    if ((r.affectedRows ?? 0) === 0) throw new ScheduleSettingsError("Only a Project Admin or Planning Manager can change the schedule calculation settings.");
  });
}

export async function addLogicException(
  db: Database,
  user: AppUser,
  input: { projectId: string; rule: string; activityCode: string; relatedCode: string; reason: string },
): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    await tx.query(
      `insert into public.logic_exceptions (project_id, rule, activity_code, related_code, reason, approved_by_name)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (project_id, rule, activity_code, related_code) do update set reason = excluded.reason, approved_by_name = excluded.approved_by_name, approved_at = now()`,
      [input.projectId, input.rule, input.activityCode, input.relatedCode, input.reason, user.name],
    );
  });
}

export async function removeLogicException(db: Database, user: AppUser, id: string): Promise<void> {
  await withUserTransaction(db, user, async (tx) => {
    const r = await tx.query("delete from public.logic_exceptions where id = $1", [id]);
    if ((r.affectedRows ?? 0) === 0) throw new ScheduleSettingsError("Exception not found, or you are not allowed to remove it.");
  });
}
