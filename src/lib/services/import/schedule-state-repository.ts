/** Loads what the importer compares against: the project's current schedule (read under RLS). */
import type { Queryable } from "@/lib/db/types";
import type { ExistingState } from "@/lib/importers/import-state";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";

export class ProjectNotFoundError extends Error {}

export async function loadExistingState(tx: Queryable, projectId: string): Promise<ExistingState> {
  const project = (
    await tx.query<{ id: string; code: string; name: string; current_data_date: string | null }>(
      "select id, code, name, current_data_date::text from public.projects where id = $1",
      [projectId],
    )
  ).rows[0];
  if (!project) throw new ProjectNotFoundError("Project not found or you are not a member of it.");

  const [wbs, calendars, subcontractors, areas, systems, activities, relationships, milestones, progress, baseline, files] = await Promise.all([
    tx.query<{ id: string; code: string; name: string; parent_code: string | null }>(
      `select w.id, w.code, w.name, p.code as parent_code from public.wbs w left join public.wbs p on p.id = w.parent_id where w.project_id = $1`,
      [projectId],
    ),
    tx.query<{ id: string; code: string }>("select id, code from public.project_calendars where project_id = $1", [projectId]),
    tx.query<{ id: string; code: string }>("select id, code from public.subcontractors where project_id = $1", [projectId]),
    tx.query<{ id: string; code: string }>("select id, code from public.areas where project_id = $1", [projectId]),
    tx.query<{ id: string; code: string }>("select id, code from public.systems where project_id = $1", [projectId]),
    tx.query<Record<string, unknown>>(
      `select a.id, a.activity_id, w.code as wbs_code, a.activity_name, a.activity_status, a.activity_type, c.code as calendar,
              a.original_duration::float8, a.actual_duration::float8, a.remaining_duration::float8,
              a.baseline_start::text, a.baseline_finish::text, a.current_start::text, a.current_finish::text,
              a.actual_start::text, a.actual_finish::text, a.early_start::text, a.early_finish::text,
              a.late_start::text, a.late_finish::text, a.total_float::float8, a.free_float::float8,
              a.physical_percent_complete::float8, a.duration_percent_complete::float8, a.critical_flag_p6,
              s.code as contractor, ar.code as area, sy.code as system,
              exists (select 1 from public.progress_updates u where u.activity_id = a.id) as has_progress
       from public.activities a
       join public.wbs w on w.id = a.wbs_id
       left join public.project_calendars c on c.id = a.calendar_id
       left join public.subcontractors s on s.id = a.responsible_contractor_id
       left join public.areas ar on ar.id = a.area_id
       left join public.systems sy on sy.id = a.system_id
       where a.project_id = $1`,
      [projectId],
    ),
    tx.query<{ id: string; pred: string; succ: string; relationship_type: RelationshipType; lag: number; lag_calendar: string | null }>(
      `select r.id, p.activity_id as pred, s.activity_id as succ, r.relationship_type, r.lag::float8 as lag, c.code as lag_calendar
       from public.activity_relationships r
       join public.activities p on p.id = r.predecessor_activity_id
       join public.activities s on s.id = r.successor_activity_id
       left join public.project_calendars c on c.id = r.lag_calendar_id
       where r.project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select m.id, m.code, m.name, w.code as wbs_code, m.baseline_date::text, m.scheduled_date::text, m.forecast_date::text,
              m.actual_date::text, m.total_float::float8
       from public.milestones m left join public.wbs w on w.id = m.wbs_id where m.project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select distinct on (u.activity_id, u.data_date)
              a.activity_id, u.data_date::text, u.revision, u.activity_status, u.physical_percent_complete::float8,
              u.actual_start::text, u.actual_finish::text, u.remaining_duration::float8
       from public.progress_updates u join public.activities a on a.id = u.activity_id
       where u.project_id = $1
       order by u.activity_id, u.data_date, u.revision desc`,
      [projectId],
    ),
    tx.query<{ name: string; is_locked: boolean; activity_id: string | null; planned_start: string | null; planned_finish: string | null }>(
      `select b.name, b.is_locked, ba.activity_id, ba.planned_start::text, ba.planned_finish::text
       from public.project_settings s
       join public.schedule_baselines b on b.id = s.active_baseline_id
       left join public.baseline_activities ba on ba.baseline_id = b.id
       where s.project_id = $1`,
      [projectId],
    ),
    tx.query<{ file_hash: string; target: string; id: string; file_name: string | null }>(
      "select file_hash, target::text, id, file_name from public.import_batches where project_id = $1 and status = 'COMMITTED' and file_hash is not null",
      [projectId],
    ),
  ]);

  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

  return {
    projectId: project.id,
    projectCode: project.code,
    projectName: project.name,
    currentDataDate: project.current_data_date,
    wbs: wbs.rows.map((w) => ({ id: w.id, code: w.code, name: w.name, parentCode: w.parent_code })),
    calendars: calendars.rows,
    subcontractors: subcontractors.rows,
    areas: areas.rows,
    systems: systems.rows,
    activities: activities.rows.map((a) => ({
      id: String(a.id),
      activityId: String(a.activity_id),
      wbsCode: String(a.wbs_code),
      activityName: String(a.activity_name),
      status: a.activity_status as ActivityStatus,
      activityType: a.activity_type as ActivityType,
      calendar: s(a.calendar),
      originalDuration: Number(a.original_duration),
      actualDuration: n(a.actual_duration),
      remainingDuration: n(a.remaining_duration),
      blStart: s(a.baseline_start),
      blFinish: s(a.baseline_finish),
      currentStart: s(a.current_start),
      currentFinish: s(a.current_finish),
      actualStart: s(a.actual_start),
      actualFinish: s(a.actual_finish),
      earlyStart: s(a.early_start),
      earlyFinish: s(a.early_finish),
      lateStart: s(a.late_start),
      lateFinish: s(a.late_finish),
      totalFloat: n(a.total_float),
      freeFloat: n(a.free_float),
      physicalPct: Number(a.physical_percent_complete),
      durationPct: Number(a.duration_percent_complete),
      criticalFlag: a.critical_flag_p6 === true,
      responsibleContractor: s(a.contractor),
      areaCode: s(a.area),
      systemCode: s(a.system),
      hasProgressHistory: a.has_progress === true,
    })),
    relationships: relationships.rows.map((r) => ({
      id: r.id,
      predecessor: r.pred,
      successor: r.succ,
      type: r.relationship_type,
      lag: Number(r.lag),
      lagCalendar: r.lag_calendar,
    })),
    milestones: milestones.rows.map((m) => ({
      id: String(m.id),
      code: String(m.code),
      name: String(m.name),
      wbsCode: s(m.wbs_code),
      baselineDate: String(m.baseline_date),
      scheduledDate: s(m.scheduled_date),
      forecastDate: s(m.forecast_date),
      actualDate: s(m.actual_date),
      totalFloat: n(m.total_float),
    })),
    progress: progress.rows.map((p) => ({
      activityId: String(p.activity_id),
      dataDate: String(p.data_date),
      revision: Number(p.revision),
      status: p.activity_status as ActivityStatus,
      physicalPct: Number(p.physical_percent_complete),
      actualStart: s(p.actual_start),
      actualFinish: s(p.actual_finish),
      remainingDuration: n(p.remaining_duration),
    })),
    activeBaseline: baseline.rows[0]
      ? {
          name: baseline.rows[0].name,
          locked: baseline.rows[0].is_locked,
          dates: new Map(
            baseline.rows
              .filter((b) => b.activity_id && b.planned_start && b.planned_finish)
              .map((b) => [b.activity_id!, { start: b.planned_start!, finish: b.planned_finish! }]),
          ),
        }
      : null,
    committedFiles: files.rows.map((f) => ({ hash: f.file_hash, target: f.target, batchId: f.id, fileName: f.file_name })),
  };
}

/**
 * Fingerprint of the project's schedule tables. A preview is only committed when the schedule has
 * not changed since it was validated (another import or edit in between).
 */
export async function scheduleStateToken(tx: Queryable, projectId: string): Promise<string> {
  const r = await tx.query<{ token: string }>(
    `select concat_ws('|',
       (select count(*) || ':' || coalesce(max(updated_at)::text, '') from public.activities where project_id = $1),
       (select count(*) || ':' || coalesce(max(updated_at)::text, '') from public.activity_relationships where project_id = $1),
       (select count(*) || ':' || coalesce(max(updated_at)::text, '') from public.wbs where project_id = $1),
       (select count(*) || ':' || coalesce(max(updated_at)::text, '') from public.milestones where project_id = $1),
       (select count(*)::text from public.progress_updates where project_id = $1),
       (select count(*)::text from public.import_batches where project_id = $1 and status = 'COMMITTED')
     ) as token`,
    [projectId],
  );
  return r.rows[0]?.token ?? "";
}
