/** Loads the progress engine inputs of a project from the database (read under RLS). */
import type { Queryable } from "@/lib/db/types";
import type { EngineActivity, GroupRef, ManualWeight, ProgressRecord, WeightingConfig } from "@/lib/domain/progress-engine/types";
import type { ActivityStatus, ActivityType, WeightLevel } from "@/lib/types/database";
import type { IsoDate, ProjectPhase } from "@/lib/types/project";
import { ProjectNotFoundError } from "../import/schedule-state-repository";

export interface ProjectHeader {
  id: string;
  code: string;
  name: string;
  currentDataDate: IsoDate | null;
  activeBaseline: { id: string; name: string } | null;
  canEdit: boolean;
  canApprove: boolean;
}

export interface WeightingConfigSummary extends WeightingConfig {
  description: string | null;
  createdAt: string;
  approvedByName: string | null;
}

export interface EngineData {
  project: ProjectHeader;
  activities: EngineActivity[];
  records: ProgressRecord[];
  /** Progress data dates + reporting period ends up to the latest data date (ascending). */
  availableDates: IsoDate[];
  configs: WeightingConfigSummary[];
  approved: WeightingConfigSummary | null;
  approvedWeights: ManualWeight[];
}

export function toConfig(r: Record<string, unknown>): WeightingConfigSummary {
  return {
    id: String(r.id),
    version: Number(r.version),
    name: String(r.name),
    description: (r.description as string | null) ?? null,
    status: r.status as WeightingConfig["status"],
    activityWeightMethod: r.activity_weight_method as WeightingConfig["activityWeightMethod"],
    groupDimension: r.group_dimension as WeightingConfig["groupDimension"],
    groupWbsLevel: r.group_wbs_level === null ? null : Number(r.group_wbs_level),
    groupWeightMethod: r.group_weight_method as WeightingConfig["groupWeightMethod"],
    actualProgressBasis: r.actual_progress_basis as WeightingConfig["actualProgressBasis"],
    plannedProgressMethod: r.planned_progress_method as WeightingConfig["plannedProgressMethod"],
    plannedDatesSource: r.planned_dates_source as WeightingConfig["plannedDatesSource"],
    approvedAt: r.approved_at ? new Date(r.approved_at as string).toISOString() : null,
    createdAt: new Date(r.created_at as string).toISOString(),
    approvedByName: (r.approved_by_name as string | null) ?? null,
  };
}

export const CONFIG_SELECT = "select c.* from public.progress_weighting_configs c";

export async function loadProjectHeader(tx: Queryable, projectId: string): Promise<ProjectHeader> {
  const p = (
    await tx.query<{ id: string; code: string; name: string; current_data_date: string | null; baseline_id: string | null; baseline_name: string | null; can_edit: boolean; can_approve: boolean }>(
      `select p.id, p.code, p.name, p.current_data_date::text, b.id as baseline_id, b.name as baseline_name,
              app.can_edit_schedule(p.id) as can_edit, app.can_manage_baselines(p.id) as can_approve
       from public.projects p
       left join public.project_settings s on s.project_id = p.id
       left join public.schedule_baselines b on b.id = s.active_baseline_id
       where p.id = $1`,
      [projectId],
    )
  ).rows[0];
  if (!p) throw new ProjectNotFoundError("Project not found or you are not a member of it.");
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    currentDataDate: p.current_data_date,
    activeBaseline: p.baseline_id ? { id: p.baseline_id, name: p.baseline_name ?? "" } : null,
    canEdit: p.can_edit,
    canApprove: p.can_approve,
  };
}

export async function loadConfigs(tx: Queryable, projectId: string): Promise<WeightingConfigSummary[]> {
  const r = await tx.query<Record<string, unknown>>(`${CONFIG_SELECT} where c.project_id = $1 order by c.version desc`, [projectId]);
  return r.rows.map(toConfig);
}

export async function loadWeights(tx: Queryable, configId: string): Promise<ManualWeight[]> {
  const r = await tx.query<{ level: WeightLevel; ref_key: string; weight: number }>(
    "select level, ref_key, weight::float8 as weight from public.progress_weights where config_id = $1",
    [configId],
  );
  return r.rows.map((w) => ({ level: w.level, refKey: w.ref_key, weight: Number(w.weight) }));
}

export async function loadEngineActivities(tx: Queryable, projectId: string, activeBaselineId: string | null): Promise<EngineActivity[]> {
  const [wbs, calendars, holidays, acts, areaRows, systemRows] = await Promise.all([
    tx.query<{ id: string; parent_id: string | null; code: string; name: string }>("select id, parent_id, code, name from public.wbs where project_id = $1", [projectId]),
    tx.query<{ id: string; work_week: number[] }>("select id, work_week from public.project_calendars where project_id = $1", [projectId]),
    tx.query<{ calendar_id: string; d: string }>(
      `select e.calendar_id, e.exception_date::text as d from public.calendar_exceptions e
       join public.project_calendars c on c.id = e.calendar_id where c.project_id = $1 and not e.is_working`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select a.id, a.activity_id, a.activity_name, a.activity_type, a.activity_status, a.phase, a.wbs_id, a.calendar_id,
              a.original_duration::float8, a.remaining_duration::float8,
              ba.planned_start::text as bl_active_start, ba.planned_finish::text as bl_active_finish,
              a.baseline_start::text, a.baseline_finish::text, a.current_start::text, a.current_finish::text,
              a.actual_start::text, a.actual_finish::text, a.physical_percent_complete::float8, a.duration_percent_complete::float8,
              a.budgeted_manhours::float8, a.total_float::float8, a.critical_flag_p6, a.area_id, a.system_id,
              sc.id as c_id, sc.code as c_code, sc.name as c_name,
              d.id as d_id, d.code as d_code, d.name as d_name, ar.id as a_id, ar.code as a_code, ar.name as a_name,
              s.id as s_id, s.code as s_code, s.name as s_name
       from public.activities a
       left join public.baseline_activities ba on ba.baseline_id = $2 and ba.activity_ref_id = a.id
       left join public.disciplines d on d.id = a.discipline_id
       left join public.areas ar on ar.id = a.area_id
       left join public.systems s on s.id = a.system_id
       left join public.subcontractors sc on sc.id = a.responsible_contractor_id
       where a.project_id = $1
       order by a.activity_id`,
      [projectId, activeBaselineId],
    ),
    tx.query<{ id: string; parent_id: string | null; code: string; name: string; area_type: string }>(
      "select id, parent_id, code, name, area_type::text from public.areas where project_id = $1",
      [projectId],
    ),
    tx.query<{ id: string; parent_id: string | null; code: string; name: string }>("select id, parent_id, code, name from public.systems where project_id = $1", [projectId]),
  ]);
  const areaById = new Map(areaRows.rows.map((r) => [r.id, r]));
  const systemById = new Map(systemRows.rows.map((r) => [r.id, r]));
  const ancestors = <T extends { id: string; parent_id: string | null }>(map: Map<string, T>, id: unknown): T[] => {
    const out: T[] = [];
    let node = id ? map.get(String(id)) : undefined;
    for (let guard = 0; node && guard < 20; guard++) {
      out.push(node);
      node = node.parent_id ? map.get(node.parent_id) : undefined;
    }
    return out;
  };

  const wbsById = new Map(wbs.rows.map((w) => [w.id, w]));
  const pathCache = new Map<string, GroupRef[]>();
  const wbsPath = (id: string): GroupRef[] => {
    const cached = pathCache.get(id);
    if (cached) return cached;
    const chain: GroupRef[] = [];
    let node = wbsById.get(id);
    for (let guard = 0; node && guard < 50; guard++) {
      if (node.parent_id === null) break; // project root is not a level
      chain.unshift({ id: node.id, code: node.code, name: node.name });
      node = wbsById.get(node.parent_id);
    }
    pathCache.set(id, chain);
    return chain;
  };
  const holidayMap = new Map<string, string[]>();
  for (const h of holidays.rows) holidayMap.set(h.calendar_id, [...(holidayMap.get(h.calendar_id) ?? []), h.d]);
  const calendarMap = new Map(calendars.rows.map((c) => [c.id, { workWeek: (c.work_week ?? []).map(Number), holidays: holidayMap.get(c.id) ?? [] }]));
  const ref = (id: unknown, code: unknown, name: unknown): GroupRef | null => (id ? { id: String(id), code: String(code), name: String(name) } : null);
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

  return acts.rows.map((a) => ({
    uuid: String(a.id),
    activityId: String(a.activity_id),
    name: String(a.activity_name),
    type: a.activity_type as ActivityType,
    status: a.activity_status as ActivityStatus,
    phase: (a.phase as ProjectPhase | null) ?? null,
    wbsPath: wbsPath(String(a.wbs_id)),
    discipline: ref(a.d_id, a.d_code, a.d_name),
    area: ref(a.a_id, a.a_code, a.a_name),
    system: ref(a.s_id, a.s_code, a.s_name),
    calendar: a.calendar_id ? (calendarMap.get(String(a.calendar_id)) ?? null) : null,
    originalDuration: Number(a.original_duration),
    remainingDuration: n(a.remaining_duration),
    baselineStart: s(a.bl_active_start),
    baselineFinish: s(a.bl_active_finish),
    blStart: s(a.baseline_start),
    blFinish: s(a.baseline_finish),
    currentStart: s(a.current_start),
    currentFinish: s(a.current_finish),
    actualStart: s(a.actual_start),
    actualFinish: s(a.actual_finish),
    physicalPct: Number(a.physical_percent_complete),
    durationPct: Number(a.duration_percent_complete),
    budgetedManhours: Number(a.budgeted_manhours),
    totalFloat: n(a.total_float),
    criticalFlagP6: a.critical_flag_p6 === true,
    contractor: ref(a.c_id, a.c_code, a.c_name),
    areaAncestors: ancestors(areaById, a.area_id).map((x) => ({ id: x.id, code: x.code, name: x.name, areaType: x.area_type })),
    systemAncestors: ancestors(systemById, a.system_id).map((x) => ({ id: x.id, code: x.code, name: x.name })),
  }));
}

export async function loadEngineData(tx: Queryable, projectId: string): Promise<EngineData> {
  const project = await loadProjectHeader(tx, projectId);
  const [activities, records, dates, configs] = await Promise.all([
    loadEngineActivities(tx, projectId, project.activeBaseline?.id ?? null),
    tx.query<Record<string, unknown>>(
      `select distinct on (u.activity_id, u.data_date) u.activity_id, u.data_date::text, u.activity_status, u.physical_percent_complete::float8,
              u.actual_start::text, u.actual_finish::text, u.remaining_duration::float8
       from public.progress_updates u where u.project_id = $1
       order by u.activity_id, u.data_date, u.revision desc`,
      [projectId],
    ),
    tx.query<{ d: string }>(
      `select d from (
         select distinct data_date::text as d from public.progress_updates where project_id = $1
         union select period_end::text from public.reporting_periods where project_id = $1
       ) x order by d`,
      [projectId],
    ),
    loadConfigs(tx, projectId),
  ]);
  const approved = configs.find((c) => c.status === "APPROVED") ?? null;
  const latest = project.currentDataDate;
  return {
    project,
    activities,
    records: records.rows.map((r) => ({
      activityUuid: String(r.activity_id),
      dataDate: String(r.data_date),
      status: r.activity_status as ActivityStatus,
      physicalPct: Number(r.physical_percent_complete),
      actualStart: (r.actual_start as string | null) ?? null,
      actualFinish: (r.actual_finish as string | null) ?? null,
      remainingDuration: r.remaining_duration === null ? null : Number(r.remaining_duration),
    })),
    availableDates: [...new Set([...dates.rows.map((d) => d.d), ...(latest ? [latest] : [])])].filter((d) => !latest || d <= latest).sort(),
    configs,
    approved,
    approvedWeights: approved ? await loadWeights(tx, approved.id) : [],
  };
}
