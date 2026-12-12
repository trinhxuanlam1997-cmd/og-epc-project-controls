/** Progress calculation for a project and data date, and saving the result per reporting period. */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { addDays } from "@/lib/domain/dates";
import { calculateProjectProgress, type EngineResult, type ProgressReport } from "@/lib/domain/progress-engine/engine";
import type { GroupProgress } from "@/lib/domain/progress-engine/rollup";
import { formatDate } from "@/lib/format";
import type { SnapshotLevel } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import { loadEngineData, type EngineData, type ProjectHeader, type WeightingConfigSummary } from "./progress-repository";

export class ProgressCalculationError extends Error {}

export interface SavedSnapshotInfo {
  dataDate: IsoDate;
  periodLabel: string;
  calculatedAt: string | null;
  weightingVersion: number | null;
  plannedPct: number;
  actualPct: number;
}

export interface ProgressPageData {
  project: ProjectHeader;
  dataDate: IsoDate | null;
  availableDates: IsoDate[];
  approvedConfig: WeightingConfigSummary | null;
  result: EngineResult | null;
  savedSnapshot: SavedSnapshotInfo | null;
}

function run(data: EngineData, dataDate: IsoDate): EngineResult {
  return calculateProjectProgress({
    currentDataDate: data.project.currentDataDate,
    dataDate,
    config: data.approved,
    manualWeights: data.approvedWeights,
    activities: data.activities,
    progressRecords: data.records,
    availableDates: data.availableDates,
  });
}

async function savedSnapshotAt(tx: Queryable, projectId: string, dataDate: IsoDate): Promise<SavedSnapshotInfo | null> {
  const r = await tx.query<{ label: string; calculated_at: string | null; version: number | null; planned: number; actual: number }>(
    `select rp.label, s.calculated_at, c.version, s.planned_percent::float8 as planned, s.actual_percent::float8 as actual
     from public.progress_snapshots s
     join public.reporting_periods rp on rp.id = s.reporting_period_id
     left join public.progress_weighting_configs c on c.id = s.weighting_config_id
     where s.project_id = $1 and s.data_date = $2 and s.level = 'PROJECT'
     order by s.updated_at desc limit 1`,
    [projectId, dataDate],
  );
  const row = r.rows[0];
  return row
    ? {
        dataDate,
        periodLabel: row.label,
        calculatedAt: row.calculated_at ? new Date(row.calculated_at).toISOString() : null,
        weightingVersion: row.version,
        plannedPct: Number(row.planned),
        actualPct: Number(row.actual),
      }
    : null;
}

/** Calculates progress at `dataDate` (default: latest data date of the project). */
export async function getProgressPage(db: Database, user: AppUser, projectId: string, dataDate: IsoDate | null): Promise<ProgressPageData> {
  return withUserTransaction(db, user, async (tx) => {
    const data = await loadEngineData(tx, projectId);
    const date = dataDate ?? data.project.currentDataDate ?? data.availableDates.at(-1) ?? null;
    return {
      project: data.project,
      dataDate: date,
      availableDates: data.availableDates,
      approvedConfig: data.approved,
      result: date ? run(data, date) : null,
      savedSnapshot: date ? await savedSnapshotAt(tx, projectId, date) : null,
    };
  });
}

/** Engine result only (used by tests and exports). */
export async function calculateProgress(db: Database, user: AppUser, projectId: string, dataDate: IsoDate): Promise<EngineResult> {
  return withUserTransaction(db, user, async (tx) => run(await loadEngineData(tx, projectId), dataDate));
}

/**
 * Saves the calculation of `dataDate` as progress snapshots of the reporting period ending on that
 * date (created when missing). Recalculating a period replaces its values; the audit log keeps the
 * previous ones.
 */
export async function saveProgressSnapshot(
  db: Database,
  user: AppUser,
  projectId: string,
  dataDate: IsoDate,
): Promise<{ periodId: string; periodCreated: boolean; rows: number }> {
  return withUserTransaction(db, user, async (tx) => {
    const data = await loadEngineData(tx, projectId);
    const result = run(data, dataDate);
    if (!result.ok) throw new ProgressCalculationError(result.message);
    if (result.overall.plannedPct === null || result.overall.actualPct === null) {
      throw new ProgressCalculationError("Overall planned progress is not available (activities without planned dates); the period cannot be saved.");
    }

    let period = (await tx.query<{ id: string }>(
      "select id from public.reporting_periods where project_id = $1 and period_end = $2 order by period_type limit 1",
      [projectId, dataDate],
    )).rows[0];
    const periodCreated = !period;
    if (!period) {
      period = (await tx.query<{ id: string }>(
        `insert into public.reporting_periods (project_id, period_type, period_start, period_end, label)
         values ($1, 'WEEKLY', $2, $3, $4) returning id`,
        [projectId, addDays(dataDate, -6), dataDate, `Data date ${formatDate(dataDate)}`],
      )).rows[0]!;
    }

    const manhours = new Map(data.activities.map((a) => [a.uuid, a.budgetedManhours]));
    const rowsFor = (level: SnapshotLevel, groups: readonly GroupProgress[], activityKey: (row: ProgressReport["activities"][number]) => string | null) =>
      groups
        .filter((g) => g.plannedPct !== null && g.actualPct !== null && g.weight > 0)
        .map((g) => {
          const members = result.activities.filter((a) => a.weightPct > 0 && (level === "PROJECT" || activityKey(a) === g.key));
          const budgeted = members.reduce((s, a) => s + (manhours.get(a.activityUuid) ?? 0), 0);
          const earned = members.reduce((s, a) => s + ((manhours.get(a.activityUuid) ?? 0) * a.actualPct) / 100, 0);
          return { level, group: g, budgeted, earned: Math.min(budgeted, earned) };
        });

    const byUuid = new Map(data.activities.map((a) => [a.uuid, a]));
    const entries = [
      ...rowsFor("PROJECT", [{ ...result.overall, key: "PROJECT", label: data.project.name }], () => "PROJECT"),
      ...rowsFor("PHASE", result.phases, (a) => a.phase ?? "UNCLASSIFIED"),
      ...rowsFor("WBS", result.breakdowns.wbs, (a) => byUuid.get(a.activityUuid)?.wbsPath[0]?.id ?? "UNASSIGNED"),
      ...rowsFor("DISCIPLINE", result.breakdowns.discipline, (a) => byUuid.get(a.activityUuid)?.discipline?.id ?? "UNASSIGNED"),
      ...rowsFor("AREA", result.breakdowns.area, (a) => byUuid.get(a.activityUuid)?.area?.id ?? "UNASSIGNED"),
      ...rowsFor("SYSTEM", result.breakdowns.system, (a) => byUuid.get(a.activityUuid)?.system?.id ?? "UNASSIGNED"),
    ];

    const baselineId = result.config.plannedDatesSource === "ACTIVE_BASELINE" ? (data.project.activeBaseline?.id ?? null) : null;
    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    for (const e of entries) {
      await tx.query(
        `insert into public.progress_snapshots
           (project_id, reporting_period_id, data_date, level, group_key, group_name, baseline_id, planned_percent, actual_percent,
            budgeted_manhours, earned_manhours, weighting_config_id, total_weight, calculated_by, calculated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, auth.uid(), now())
         on conflict (reporting_period_id, level, group_key) do update set
           data_date = excluded.data_date, group_name = excluded.group_name, baseline_id = excluded.baseline_id,
           planned_percent = excluded.planned_percent, actual_percent = excluded.actual_percent,
           budgeted_manhours = excluded.budgeted_manhours, earned_manhours = excluded.earned_manhours,
           weighting_config_id = excluded.weighting_config_id, total_weight = excluded.total_weight,
           calculated_by = excluded.calculated_by, calculated_at = excluded.calculated_at`,
        [
          projectId,
          period.id,
          dataDate,
          e.level,
          e.group.key,
          e.group.label,
          baselineId,
          round4(e.group.plannedPct!),
          round4(e.group.actualPct!),
          Math.round(e.budgeted * 100) / 100,
          Math.round(e.earned * 100) / 100,
          result.config.id,
          Math.round(e.group.weight * 1e6) / 1e6,
        ],
      );
    }
    return { periodId: period.id, periodCreated, rows: entries.length };
  });
}
