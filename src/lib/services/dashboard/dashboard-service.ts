/**
 * Advanced progress dashboard: one query builds every KPI, chart and table for a project, data date
 * and filter set, so that all of them always show the same scope. Data comes from the database
 * only (no generated values); progress figures use the approved weighting configuration.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { progressByKey } from "@/lib/domain/dashboard/breakdown";
import { activityMatches, isFiltered, recordMatches, type DashboardFilter, type DimensionRecord } from "@/lib/domain/dashboard/filters";
import { manpowerAt, manpowerHistogram, type ManpowerEntry, type ManpowerPoint } from "@/lib/domain/dashboard/manpower";
import { plannedProgressNote } from "@/lib/domain/dashboard/planned-note";
import { buildSCurve, type SCurvePoint4 } from "@/lib/domain/dashboard/s-curve";
import { buildTimeline, nextPeriodEnd, type Granularity } from "@/lib/domain/dashboard/timeline";
import { compareDates, maxDate, minDate } from "@/lib/domain/dates";
import { calculateProjectProgress, type ActivityRow } from "@/lib/domain/progress-engine/engine";
import type { GroupProgress, PpiStatus } from "@/lib/domain/progress-engine/rollup";
import type { EngineActivity } from "@/lib/domain/progress-engine/types";
import { evaluateMilestone, MILESTONE_STATUS_LABEL, selectCriticalActivities, type MilestoneReportStatus } from "@/lib/domain/schedule-reports";
import type { IsoDate } from "@/lib/types/project";
import { loadEngineData } from "../progress/progress-repository";

export type AreaLevel = "UNIT" | "ZONE" | "MODULE" | "AREA" | "SYSTEM" | "SUBSYSTEM";
export const AREA_LEVELS: ReadonlyArray<{ level: AreaLevel; label: string }> = [
  { level: "UNIT", label: "Unit" },
  { level: "ZONE", label: "Zone" },
  { level: "MODULE", label: "Module" },
  { level: "SYSTEM", label: "System" },
  { level: "SUBSYSTEM", label: "Subsystem" },
  { level: "AREA", label: "Other area" },
];

export interface DashboardQuery {
  projectId: string;
  dataDate: IsoDate | null;
  filter: DashboardFilter;
  granularity: Granularity;
  manpowerRange: { from: IsoDate | null; to: IsoDate | null };
}

export interface FilterOption {
  id: string;
  code: string;
  name: string;
}

export interface MilestoneRow {
  code: string;
  name: string;
  baselineDate: IsoDate;
  currentDate: IsoDate | null;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
  varianceDays: number | null;
  status: MilestoneReportStatus;
  statusLabel: string;
}

export interface DashboardKpis {
  plannedPct: number | null;
  /** Why Planned % is missing or partial (activities without planned dates); null when complete. */
  plannedNote: string | null;
  actualPct: number | null;
  forecast: { date: IsoDate; pct: number | null } | null;
  scheduleVariance: number | null;
  ppi: number | null;
  ppiStatus: PpiStatus;
  totalActivities: number;
  completedActivities: number;
  delayedActivities: number;
  criticalActivities: number;
  manpower: { date: IsoDate; actual: number; planned: number } | null;
  openConstraints: number;
}

export interface DashboardData {
  project: { id: string; code: string; name: string; isSample: boolean; currentDataDate: IsoDate | null };
  dataDate: IsoDate | null;
  isLatestDataDate: boolean;
  filter: DashboardFilter;
  filtered: boolean;
  granularity: Granularity;
  options: { disciplines: FilterOption[]; areas: Array<FilterOption & { type: string; depth: number }>; contractors: FilterOption[] };
  /** Null when progress cannot be calculated (reason in `progressMessage`). */
  progressMessage: string | null;
  weighting: { version: number; name: string } | null;
  kpis: DashboardKpis;
  sCurve: SCurvePoint4[];
  disciplines: Array<GroupProgress & { hasActivities: boolean }>;
  areas: Record<AreaLevel, GroupProgress[]>;
  manpower: { points: ManpowerPoint[]; hasData: boolean; recordedByArea: boolean };
  milestones: MilestoneRow[];
  criticalThresholdDays: number;
}

const EMPTY_AREAS = (): Record<AreaLevel, GroupProgress[]> => ({ UNIT: [], ZONE: [], MODULE: [], AREA: [], SYSTEM: [], SUBSYSTEM: [] });

async function loadExtras(tx: Queryable, projectId: string) {
  const [disciplines, areas, contractors, manpower, constraints, milestones, settings, sample] = await Promise.all([
    tx.query<FilterOption & { sort_order: number }>("select id, code, name, sort_order from public.disciplines where project_id = $1 order by sort_order, code", [projectId]),
    tx.query<FilterOption & { parent_id: string | null; area_type: string; sort_order: number }>(
      "select id, code, name, parent_id, area_type::text, sort_order from public.areas where project_id = $1 order by sort_order, code",
      [projectId],
    ),
    tx.query<FilterOption>("select id, code, name from public.subcontractors where project_id = $1 order by code", [projectId]),
    tx.query<Record<string, unknown>>(
      `select report_date::text, discipline_id, area_id, subcontractor_id, planned_headcount, actual_headcount, forecast_headcount
       from public.manpower_updates where project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select c.discipline_id, c.area_id, a.responsible_contractor_id as contractor_id, c.raised_date::text, c.closed_date::text, c.status::text
       from public.constraints c left join public.activities a on a.id = c.activity_id where c.project_id = $1`,
      [projectId],
    ),
    tx.query<Record<string, unknown>>(
      `select code, name, baseline_date::text, scheduled_date::text, forecast_date::text, actual_date::text
       from public.milestones where project_id = $1 order by sort_order, baseline_date, code`,
      [projectId],
    ),
    tx.query<{ threshold: number | null }>("select critical_float_threshold_days::float8 as threshold from public.project_settings where project_id = $1", [projectId]),
    tx.query<{ sample: boolean }>("select exists (select 1 from public.import_batches where project_id = $1 and source_type = 'SEED') as sample", [projectId]),
  ]);
  return { disciplines: disciplines.rows, areas: areas.rows, contractors: contractors.rows, manpower: manpower.rows, constraints: constraints.rows, milestones: milestones.rows, threshold: settings.rows[0]?.threshold ?? 0, isSample: sample.rows[0]?.sample ?? false };
}

function areaKey(a: EngineActivity, level: AreaLevel): { key: string; label: string } | null {
  if (level === "SYSTEM") {
    const top = a.systemAncestors?.at(-1);
    return top ? { key: top.id, label: `${top.code} ${top.name}` } : null;
  }
  if (level === "SUBSYSTEM") {
    const s = a.systemAncestors;
    return s && s.length > 1 ? { key: s[0]!.id, label: `${s[0]!.code} ${s[0]!.name}` } : null;
  }
  const node = a.areaAncestors?.find((x) => x.areaType === level);
  return node ? { key: node.id, label: `${node.code} ${node.name}` } : null;
}

export async function getDashboard(db: Database, user: AppUser, query: DashboardQuery): Promise<DashboardData> {
  return withUserTransaction(db, user, async (tx) => {
    const data = await loadEngineData(tx, query.projectId);
    const extras = await loadExtras(tx, query.projectId);
    const project = { id: data.project.id, code: data.project.code, name: data.project.name, isSample: extras.isSample, currentDataDate: data.project.currentDataDate };
    const dataDate = query.dataDate ?? data.project.currentDataDate ?? data.availableDates.at(-1) ?? null;
    const filter = query.filter;
    const areaParents = new Map(extras.areas.map((a) => [a.id, a.parent_id]));

    // Filter options (areas indented by hierarchy).
    const depthOf = (id: string): number => {
      let d = 0;
      for (let p = areaParents.get(id); p && d < 20; p = areaParents.get(p)) d++;
      return d;
    };
    const orderedAreas: Array<FilterOption & { type: string; depth: number }> = [];
    const visit = (parent: string | null) => {
      for (const a of extras.areas.filter((x) => x.parent_id === parent)) {
        orderedAreas.push({ id: a.id, code: a.code, name: a.name, type: a.area_type, depth: depthOf(a.id) });
        visit(a.id);
      }
    };
    visit(null);
    const options = {
      disciplines: extras.disciplines.map(({ id, code, name }) => ({ id, code, name })),
      areas: orderedAreas,
      contractors: extras.contractors,
    };

    // Manpower (independent of the weighting configuration).
    const manpowerEntries: ManpowerEntry[] = extras.manpower.map((m) => ({
      reportDate: String(m.report_date),
      disciplineId: (m.discipline_id as string | null) ?? null,
      areaId: (m.area_id as string | null) ?? null,
      contractorId: (m.subcontractor_id as string | null) ?? null,
      planned: Number(m.planned_headcount ?? 0),
      actual: m.actual_headcount === null || m.actual_headcount === undefined ? null : Number(m.actual_headcount),
      forecast: m.forecast_headcount === null || m.forecast_headcount === undefined ? null : Number(m.forecast_headcount),
    }));
    const manpower = {
      points: manpowerHistogram(manpowerEntries, filter, areaParents, query.granularity, query.manpowerRange),
      hasData: manpowerEntries.length > 0,
      recordedByArea: manpowerEntries.some((e) => e.areaId !== null),
    };

    // Constraints open at the data date.
    const openConstraints = dataDate
      ? extras.constraints.filter((c) => {
          const rec: DimensionRecord = { disciplineId: (c.discipline_id as string | null) ?? null, areaId: (c.area_id as string | null) ?? null, contractorId: (c.contractor_id as string | null) ?? null };
          const raised = String(c.raised_date);
          const closed = (c.closed_date as string | null) ?? null;
          return c.status !== "CANCELLED" && compareDates(raised, dataDate) <= 0 && (!closed || compareDates(closed, dataDate) > 0) && recordMatches(rec, filter, areaParents);
        }).length
      : 0;

    // Milestones as known at the data date (an actual after the data date is not yet achieved).
    const milestones: MilestoneRow[] = dataDate
      ? extras.milestones.map((m) => {
          const actual = (m.actual_date as string | null) ?? null;
          const known = actual && compareDates(actual, dataDate) <= 0 ? actual : null;
          const forecastDate = (m.forecast_date as string | null) ?? (actual && !known ? actual : null);
          const ev = evaluateMilestone({ baselineDate: String(m.baseline_date), scheduledDate: (m.scheduled_date as string | null) ?? null, forecastDate, actualDate: known }, dataDate);
          return {
            code: String(m.code),
            name: String(m.name),
            baselineDate: String(m.baseline_date),
            currentDate: (m.scheduled_date as string | null) ?? null,
            forecastDate: known ? null : forecastDate ?? ((m.scheduled_date as string | null) ?? null),
            actualDate: known,
            varianceDays: ev.varianceDays,
            status: ev.status,
            statusLabel: MILESTONE_STATUS_LABEL[ev.status],
          };
        })
      : [];

    const base: DashboardData = {
      project,
      dataDate,
      isLatestDataDate: !data.project.currentDataDate || dataDate === data.project.currentDataDate,
      filter,
      filtered: isFiltered(filter),
      granularity: query.granularity,
      options,
      progressMessage: null,
      weighting: data.approved ? { version: data.approved.version, name: data.approved.name } : null,
      kpis: {
        plannedPct: null,
        plannedNote: null,
        actualPct: null,
        forecast: null,
        scheduleVariance: null,
        ppi: null,
        ppiStatus: "NOT_AVAILABLE",
        totalActivities: 0,
        completedActivities: 0,
        delayedActivities: 0,
        criticalActivities: 0,
        manpower: dataDate ? manpowerAt(manpowerEntries, filter, areaParents, dataDate) : null,
        openConstraints,
      },
      sCurve: [],
      disciplines: [],
      areas: EMPTY_AREAS(),
      manpower,
      milestones,
      criticalThresholdDays: extras.threshold,
    };
    if (!dataDate) return { ...base, progressMessage: "The project has no data date yet. Import a schedule first." };

    const scope = (a: EngineActivity) => activityMatches(a, filter);
    const result = calculateProjectProgress({
      currentDataDate: data.project.currentDataDate,
      dataDate,
      config: data.approved,
      manualWeights: data.approvedWeights,
      activities: data.activities,
      progressRecords: data.records,
      availableDates: data.availableDates,
      scope,
    });
    const scoped = data.activities.filter(scope);
    const counts = {
      totalActivities: scoped.length,
      completedActivities: scoped.filter((a) => (result.ok ? result.activities.find((r) => r.activityUuid === a.uuid)?.status : a.status) === "COMPLETED").length,
    };
    if (!result.ok) return { ...base, progressMessage: result.message, kpis: { ...base.kpis, ...counts } };

    const rows = result.activities;
    const rowByUuid = new Map(rows.map((r) => [r.activityUuid, r]));
    const byUuid = new Map(data.activities.map((a) => [a.uuid, a]));
    const critical = selectCriticalActivities(
      rows.map((r) => {
        const a = byUuid.get(r.activityUuid)!;
        return { activityId: r.activityId, status: r.status, totalFloat: a.totalFloat, criticalFlagP6: a.criticalFlagP6 ?? false, earlyStart: null, currentStart: a.currentStart };
      }),
      extras.threshold,
    );

    // S-curve over the life of the filtered scope.
    const weights = new Map(rows.filter((r) => r.weightPct > 0).map((r) => [r.activityUuid, r.weightPct / 100]));
    const weighted = scoped.filter((a) => weights.has(a.uuid));
    let sCurve: SCurvePoint4[] = [];
    let forecast: DashboardKpis["forecast"] = null;
    if (weighted.length > 0) {
      const starts = weighted.flatMap((a) => [rowByUuid.get(a.uuid)?.plannedStart, a.currentStart, a.actualStart]).filter((d): d is IsoDate => Boolean(d));
      const finishes = weighted.flatMap((a) => [rowByUuid.get(a.uuid)?.plannedFinish, a.currentFinish, rowByUuid.get(a.uuid)?.forecastFinish]).filter((d): d is IsoDate => Boolean(d));
      const start = starts.length ? minDate(starts) : dataDate;
      const end = maxDate([...finishes, dataDate]);
      const curveInput = {
        activities: weighted,
        weights,
        config: result.config,
        records: data.records,
        currentDataDate: data.project.currentDataDate,
        dataDate,
        firstActualDate: data.availableDates[0] ?? dataDate,
      };
      sCurve = buildSCurve({ ...curveInput, timeline: buildTimeline(compareDates(start, dataDate) <= 0 ? start : dataDate, end, dataDate, query.granularity) });
      const next = nextPeriodEnd(dataDate, query.granularity);
      forecast = { date: next, pct: buildSCurve({ ...curveInput, timeline: [next] })[0]?.forecast ?? null };
    }

    // Discipline progress: every discipline of the project, in project order.
    const disciplineGroups = progressByKey(rows, (r) => {
      const d = byUuid.get(r.activityUuid)?.discipline;
      return d ? { key: d.id, label: d.name } : null;
    }, { includeUnassigned: true });
    const disciplines = [
      ...extras.disciplines.map((d) => {
        const g = disciplineGroups.find((x) => x.key === d.id);
        return g ? { ...g, hasActivities: true } : { key: d.id, label: d.name, weight: 0, activityCount: 0, missingPlanned: 0, plannedPct: null, actualPct: null, scheduleVariance: null, ppi: null, ppiStatus: "NOT_AVAILABLE" as const, hasActivities: false };
      }),
      ...disciplineGroups.filter((g) => g.key === "UNASSIGNED").map((g) => ({ ...g, label: "No discipline", hasActivities: true })),
    ];

    const areas = EMPTY_AREAS();
    for (const { level } of AREA_LEVELS) {
      areas[level] = progressByKey(rows, (r: ActivityRow) => {
        const a = byUuid.get(r.activityUuid);
        return a ? areaKey(a, level) : null;
      });
    }

    return {
      ...base,
      weighting: { version: result.config.version, name: result.config.name },
      isLatestDataDate: result.isLatestDataDate,
      kpis: {
        ...base.kpis,
        plannedPct: result.overall.plannedPct,
        plannedNote: plannedProgressNote({
          plannedPct: result.overall.plannedPct,
          missingPlanned: result.overall.missingPlanned,
          weightedActivities: result.overall.activityCount,
          source: result.config.plannedDatesSource,
          hasActiveBaseline: data.project.activeBaseline !== null,
        }),
        actualPct: result.overall.actualPct,
        forecast,
        scheduleVariance: result.overall.scheduleVariance,
        ppi: result.overall.ppi,
        ppiStatus: result.overall.ppiStatus,
        totalActivities: result.counts.activities,
        completedActivities: result.counts.completed,
        delayedActivities: result.counts.delayed,
        criticalActivities: critical.length,
      },
      sCurve,
      disciplines,
      areas,
    };
  });
}
