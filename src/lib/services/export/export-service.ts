/** Loads schedule data for Excel exports (read under the user's RLS identity). */
import { withUserTransaction, type AppUser, type Database } from "@/lib/db";
import { buildExportWorkbook, type ExportData, type ExportReport } from "@/lib/exporters/schedule-export";
import { fileNamePart, workbookToBuffer } from "@/lib/exporters/excel-writer";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { ProjectNotFoundError } from "../import/schedule-state-repository";

export async function loadExportData(db: Database, user: AppUser, projectId: string, requestedDate: IsoDate | null): Promise<ExportData> {
  return withUserTransaction(db, user, async (tx) => {
    const p = (
      await tx.query<{ code: string; name: string; current_data_date: string | null; threshold: number | null; last_progress: string | null }>(
        `select p.code, p.name, p.current_data_date::text,
                s.critical_float_threshold_days::float8 as threshold,
                (select max(data_date)::text from public.progress_updates u where u.project_id = p.id) as last_progress
         from public.projects p left join public.project_settings s on s.project_id = p.id where p.id = $1`,
        [projectId],
      )
    ).rows[0];
    if (!p) throw new ProjectNotFoundError("Project not found or you are not a member of it.");
    const dataDate = requestedDate ?? p.current_data_date ?? p.last_progress ?? new Date().toISOString().slice(0, 10);

    const [acts, rels, prog, ms] = await Promise.all([
      tx.query<Record<string, unknown>>(
        `select a.activity_id, w.code as wbs_code, a.activity_name, a.activity_status, a.activity_type, c.code as calendar,
                a.original_duration::float8, a.actual_duration::float8, a.remaining_duration::float8,
                a.baseline_start::text, a.baseline_finish::text, a.current_start::text, a.current_finish::text,
                a.actual_start::text, a.actual_finish::text, a.early_start::text, a.early_finish::text,
                a.late_start::text, a.late_finish::text, a.total_float::float8, a.free_float::float8,
                a.physical_percent_complete::float8, a.duration_percent_complete::float8, a.critical_flag_p6,
                s.code as contractor, ar.code as area, sy.code as system
         from public.activities a
         join public.wbs w on w.id = a.wbs_id
         left join public.project_calendars c on c.id = a.calendar_id
         left join public.subcontractors s on s.id = a.responsible_contractor_id
         left join public.areas ar on ar.id = a.area_id
         left join public.systems sy on sy.id = a.system_id
         where a.project_id = $1
         order by w.path, coalesce(a.current_start, a.baseline_start), a.activity_id`,
        [projectId],
      ),
      tx.query<{ pred: string; succ: string; relationship_type: RelationshipType; lag: number; lag_calendar: string | null }>(
        `select p.activity_id as pred, s.activity_id as succ, r.relationship_type, r.lag::float8 as lag, c.code as lag_calendar
         from public.activity_relationships r
         join public.activities p on p.id = r.predecessor_activity_id
         join public.activities s on s.id = r.successor_activity_id
         left join public.project_calendars c on c.id = r.lag_calendar_id
         where r.project_id = $1 order by p.activity_id, s.activity_id`,
        [projectId],
      ),
      tx.query<Record<string, unknown>>(
        `select distinct on (u.activity_id) u.data_date::text, w.code as wbs_code, a.activity_id, a.activity_name, u.revision,
                u.activity_status, u.physical_percent_complete::float8, u.actual_start::text, u.actual_finish::text,
                u.remaining_duration::float8, u.remarks
         from public.progress_updates u
         join public.activities a on a.id = u.activity_id
         join public.wbs w on w.id = a.wbs_id
         where u.project_id = $1 and u.data_date = $2
         order by u.activity_id, u.revision desc`,
        [projectId, dataDate],
      ),
      tx.query<Record<string, unknown>>(
        `select m.code, m.name, w.code as wbs_code, m.baseline_date::text, m.scheduled_date::text, m.forecast_date::text,
                m.actual_date::text, m.total_float::float8
         from public.milestones m left join public.wbs w on w.id = m.wbs_id
         where m.project_id = $1 order by m.sort_order, m.baseline_date, m.code`,
        [projectId],
      ),
    ]);

    const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      project: { code: p.code, name: p.name },
      dataDate,
      exportedBy: user.name,
      exportedAt: new Date(),
      criticalThresholdDays: p.threshold ?? 0,
      activities: acts.rows.map((a) => ({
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
        area: s(a.area),
        system: s(a.system),
      })),
      relationships: rels.rows.map((r) => ({ predecessor: r.pred, successor: r.succ, type: r.relationship_type, lag: Number(r.lag), lagCalendar: r.lag_calendar })),
      progress: prog.rows
        .map((u) => ({
          dataDate: String(u.data_date),
          wbsCode: String(u.wbs_code),
          activityId: String(u.activity_id),
          activityName: String(u.activity_name),
          revision: Number(u.revision),
          status: u.activity_status as ActivityStatus,
          physicalPct: Number(u.physical_percent_complete),
          actualStart: s(u.actual_start),
          actualFinish: s(u.actual_finish),
          remainingDuration: n(u.remaining_duration),
          remarks: s(u.remarks),
        }))
        .sort((a, b) => a.wbsCode.localeCompare(b.wbsCode) || a.activityId.localeCompare(b.activityId)),
      milestones: ms.rows.map((m) => ({
        code: String(m.code),
        name: String(m.name),
        wbsCode: s(m.wbs_code),
        baselineDate: String(m.baseline_date),
        scheduledDate: s(m.scheduled_date),
        forecastDate: s(m.forecast_date),
        actualDate: s(m.actual_date),
        totalFloat: n(m.total_float),
      })),
    };
  });
}

export async function exportReport(
  db: Database,
  user: AppUser,
  projectId: string,
  report: ExportReport,
  dataDate: IsoDate | null,
): Promise<{ fileName: string; bytes: Uint8Array }> {
  const data = await loadExportData(db, user, projectId, dataDate);
  const bytes = await workbookToBuffer(buildExportWorkbook(report, data));
  return { fileName: `${fileNamePart(data.project.code)}_${report}_${data.dataDate}.xlsx`, bytes };
}
