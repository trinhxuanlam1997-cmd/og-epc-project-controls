/** Loads the schedule network of a project for the CPM analysis (read under RLS). */
import type { Queryable } from "@/lib/db/types";
import type { WorkCalendar } from "@/lib/domain/cpm/work-calendar";
import type { LogicException } from "@/lib/domain/cpm/logic-validation";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate, ProjectPhase } from "@/lib/types/project";
import { ProjectNotFoundError } from "../import/schedule-state-repository";

export interface ScheduleSettings {
  progressMode: "RETAINED_LOGIC" | "PROGRESS_OVERRIDE";
  lagCalendar: "PREDECESSOR" | "SUCCESSOR" | "TWENTY_FOUR_HOUR" | "PROJECT_DEFAULT";
  totalFloatMode: "FINISH_FLOAT" | "START_FLOAT" | "SMALLEST";
  criticalDefinition: "TOTAL_FLOAT" | "LONGEST_PATH";
  openEndedCritical: boolean;
  mustFinishBy: IsoDate | null;
  criticalThresholdDays: number;
  nearCriticalThresholdDays: number;
  excessiveLagDays: number;
  defaultCalendarCode: string | null;
}

export interface ScheduleActivity {
  uuid: string;
  activityId: string;
  name: string;
  wbsCode: string;
  phase: ProjectPhase | null;
  type: ActivityType;
  status: ActivityStatus;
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
  p6: { earlyStart: IsoDate | null; earlyFinish: IsoDate | null; lateStart: IsoDate | null; lateFinish: IsoDate | null; totalFloat: number | null; freeFloat: number | null; critical: boolean };
  baselineTotalFloat: number | null;
}

export interface ScheduleRelationship {
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
  lagCalendarCode: string | null;
}

export interface ScheduleData {
  project: { id: string; code: string; name: string; currentDataDate: IsoDate | null; canEdit: boolean; canApprove: boolean; activeBaseline: string | null };
  settings: ScheduleSettings;
  calendars: Map<string, WorkCalendar>;
  activities: ScheduleActivity[];
  relationships: ScheduleRelationship[];
  exceptions: Array<LogicException & { id: string }>;
}

export async function loadSchedule(tx: Queryable, projectId: string): Promise<ScheduleData> {
  const p = (
    await tx.query<Record<string, unknown>>(
      `select p.id, p.code, p.name, p.current_data_date::text, app.can_edit_schedule(p.id) as can_edit, app.can_manage_baselines(p.id) as can_approve,
              s.cpm_progress_mode::text, s.cpm_lag_calendar::text, s.cpm_total_float_mode::text, s.cpm_critical_definition::text,
              s.cpm_open_ended_critical, s.cpm_must_finish_by::text, s.critical_float_threshold_days::float8, s.near_critical_float_days::float8,
              s.excessive_lag_days::float8, s.active_baseline_id, c.code as default_calendar, b.name as baseline_name
       from public.projects p
       left join public.project_settings s on s.project_id = p.id
       left join public.project_calendars c on c.id = s.default_calendar_id
       left join public.schedule_baselines b on b.id = s.active_baseline_id
       where p.id = $1`,
      [projectId],
    )
  ).rows[0];
  if (!p) throw new ProjectNotFoundError("Project not found or you are not a member of it.");

  const [cals, hols, acts, rels, exceptions] = await Promise.all([
    tx.query<{ id: string; code: string; work_week: number[] }>("select id, code, work_week from public.project_calendars where project_id = $1", [projectId]),
    tx.query<{ calendar_id: string; d: string; is_working: boolean }>(
      `select e.calendar_id, e.exception_date::text as d, e.is_working from public.calendar_exceptions e join public.project_calendars c on c.id = e.calendar_id
       where c.project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select a.id, a.activity_id, a.activity_name, w.code as wbs_code, a.phase, a.activity_type, a.activity_status, c.code as calendar,
              a.original_duration::float8, a.remaining_duration::float8, a.physical_percent_complete::float8,
              a.baseline_start::text, a.baseline_finish::text, a.current_start::text, a.current_finish::text, a.actual_start::text, a.actual_finish::text,
              a.early_start::text, a.early_finish::text, a.late_start::text, a.late_finish::text, a.total_float::float8, a.free_float::float8, a.critical_flag_p6,
              ba.total_float::float8 as baseline_tf
       from public.activities a
       join public.wbs w on w.id = a.wbs_id
       left join public.project_calendars c on c.id = a.calendar_id
       left join public.project_settings s on s.project_id = a.project_id
       left join public.baseline_activities ba on ba.baseline_id = s.active_baseline_id and ba.activity_ref_id = a.id
       where a.project_id = $1
       order by coalesce(a.current_start, a.baseline_start), a.activity_id`,
      [projectId],
    ),
    // Activity codes are resolved from the activities loaded above (no join: avoids two extra
    // row-level-security checks per relationship on large schedules).
    tx.query<{ pred_id: string; succ_id: string; relationship_type: RelationshipType; lag: number; lag_calendar: string | null }>(
      `select r.predecessor_activity_id as pred_id, r.successor_activity_id as succ_id, r.relationship_type, r.lag::float8 as lag, c.code as lag_calendar
       from public.activity_relationships r
       left join public.project_calendars c on c.id = r.lag_calendar_id
       where r.project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>("select id, rule, activity_code, related_code, reason, approved_by_name, approved_at from public.logic_exceptions where project_id = $1", [projectId]),
  ]);

  const codeById = new Map(acts.rows.map((a) => [String(a.id), String(a.activity_id)]));
  const holidays = new Map<string, Set<string>>();
  const workingDays = new Map<string, Set<string>>();
  for (const h of hols.rows) {
    const target = h.is_working ? workingDays : holidays;
    target.set(h.calendar_id, (target.get(h.calendar_id) ?? new Set()).add(h.d));
  }
  const calendars = new Map(
    cals.rows.map((c) => [
      c.code,
      { code: c.code, workWeek: (c.work_week ?? []).map(Number), holidays: holidays.get(c.id) ?? new Set<string>(), workingDays: workingDays.get(c.id) ?? new Set<string>() },
    ]),
  );
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

  return {
    project: {
      id: String(p.id),
      code: String(p.code),
      name: String(p.name),
      currentDataDate: s(p.current_data_date),
      canEdit: p.can_edit === true,
      canApprove: p.can_approve === true,
      activeBaseline: s(p.baseline_name),
    },
    settings: {
      progressMode: (s(p.cpm_progress_mode) ?? "RETAINED_LOGIC") as ScheduleSettings["progressMode"],
      lagCalendar: (s(p.cpm_lag_calendar) ?? "PREDECESSOR") as ScheduleSettings["lagCalendar"],
      totalFloatMode: (s(p.cpm_total_float_mode) ?? "FINISH_FLOAT") as ScheduleSettings["totalFloatMode"],
      criticalDefinition: (s(p.cpm_critical_definition) ?? "TOTAL_FLOAT") as ScheduleSettings["criticalDefinition"],
      openEndedCritical: p.cpm_open_ended_critical === true,
      mustFinishBy: s(p.cpm_must_finish_by),
      criticalThresholdDays: n(p.critical_float_threshold_days) ?? 0,
      nearCriticalThresholdDays: n(p.near_critical_float_days) ?? 10,
      excessiveLagDays: n(p.excessive_lag_days) ?? 10,
      defaultCalendarCode: s(p.default_calendar),
    },
    calendars,
    activities: acts.rows.map((a) => ({
      uuid: String(a.id),
      activityId: String(a.activity_id),
      name: String(a.activity_name),
      wbsCode: String(a.wbs_code),
      phase: (a.phase as ProjectPhase | null) ?? null,
      type: a.activity_type as ActivityType,
      status: a.activity_status as ActivityStatus,
      calendarCode: s(a.calendar),
      originalDuration: Number(a.original_duration),
      remainingDuration: n(a.remaining_duration),
      physicalPct: Number(a.physical_percent_complete),
      baselineStart: s(a.baseline_start),
      baselineFinish: s(a.baseline_finish),
      currentStart: s(a.current_start),
      currentFinish: s(a.current_finish),
      actualStart: s(a.actual_start),
      actualFinish: s(a.actual_finish),
      p6: {
        earlyStart: s(a.early_start),
        earlyFinish: s(a.early_finish),
        lateStart: s(a.late_start),
        lateFinish: s(a.late_finish),
        totalFloat: n(a.total_float),
        freeFloat: n(a.free_float),
        critical: a.critical_flag_p6 === true,
      },
      baselineTotalFloat: n(a.baseline_tf),
    })),
    relationships: rels.rows.flatMap((r) => {
      const predecessor = codeById.get(r.pred_id);
      const successor = codeById.get(r.succ_id);
      return predecessor && successor ? [{ predecessor, successor, type: r.relationship_type, lag: Number(r.lag), lagCalendarCode: r.lag_calendar }] : [];
    }),
    exceptions: exceptions.rows.map((e) => ({
      id: String(e.id),
      rule: String(e.rule),
      activityCode: String(e.activity_code),
      relatedCode: String(e.related_code ?? ""),
      reason: String(e.reason),
      approvedByName: (e.approved_by_name as string | null) ?? null,
      approvedAt: new Date(e.approved_at as string).toISOString(),
    })),
  };
}
