/** Schedule versions: capture the current schedule (after imports or on request) and compare versions. */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { compareVersions, type VersionComparison, type VersionData } from "@/lib/domain/cpm/schedule-review";
import type { ActivityStatus, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export const CURRENT_VERSION = "CURRENT";

export interface SnapshotSummary {
  id: string;
  label: string;
  dataDate: IsoDate | null;
  source: "IMPORT" | "MANUAL";
  createdAt: string;
  createdBy: string | null;
  activities: number;
  relationships: number;
}

/** Copies the current activities and relationships into a new version (inside the caller's transaction). */
export async function captureSnapshot(
  tx: Queryable,
  projectId: string,
  label: string,
  source: "IMPORT" | "MANUAL",
  options: { importBatchId?: string | null; createdByName?: string | null } = {},
): Promise<string> {
  const r = await tx.query<{ id: string }>(
    `insert into public.schedule_snapshots (project_id, label, data_date, source, import_batch_id, created_by_name)
     select id, $2, current_data_date, $3, $4, $5 from public.projects where id = $1 returning id`,
    [projectId, label, source, options.importBatchId ?? null, options.createdByName ?? null],
  );
  const id = r.rows[0]?.id;
  if (!id) throw new Error("Project not found.");
  await tx.query(
    `insert into public.schedule_snapshot_activities
       (project_id, snapshot_id, activity_id, activity_name, wbs_code, activity_type, activity_status, calendar_code, original_duration, remaining_duration,
        baseline_start, baseline_finish, current_start, current_finish, actual_start, actual_finish, total_float, free_float, physical_percent_complete)
     select a.project_id, $2, a.activity_id, a.activity_name, w.code, a.activity_type, a.activity_status, c.code, a.original_duration, a.remaining_duration,
            a.baseline_start, a.baseline_finish, a.current_start, a.current_finish, a.actual_start, a.actual_finish, a.total_float, a.free_float, a.physical_percent_complete
     from public.activities a join public.wbs w on w.id = a.wbs_id left join public.project_calendars c on c.id = a.calendar_id
     where a.project_id = $1`,
    [projectId, id],
  );
  await tx.query(
    `insert into public.schedule_snapshot_relationships (project_id, snapshot_id, predecessor_code, successor_code, relationship_type, lag)
     select r.project_id, $2, p.activity_id, s.activity_id, r.relationship_type, r.lag
     from public.activity_relationships r join public.activities p on p.id = r.predecessor_activity_id join public.activities s on s.id = r.successor_activity_id
     where r.project_id = $1`,
    [projectId, id],
  );
  return id;
}

export async function createSnapshot(db: Database, user: AppUser, projectId: string, label: string): Promise<string> {
  return withUserTransaction(db, user, (tx) => captureSnapshot(tx, projectId, label, "MANUAL", { createdByName: user.name }));
}

export async function listSnapshots(db: Database, user: AppUser, projectId: string): Promise<SnapshotSummary[]> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `select s.id, s.label, s.data_date::text, s.source::text, s.created_at, s.created_by_name,
              (select count(*)::int from public.schedule_snapshot_activities a where a.snapshot_id = s.id) as activities,
              (select count(*)::int from public.schedule_snapshot_relationships r where r.snapshot_id = s.id) as relationships
       from public.schedule_snapshots s where s.project_id = $1 order by s.created_at desc`,
      [projectId],
    );
    return r.rows.map((s) => ({
      id: String(s.id),
      label: String(s.label),
      dataDate: (s.data_date as string | null) ?? null,
      source: s.source as SnapshotSummary["source"],
      createdAt: new Date(s.created_at as string).toISOString(),
      createdBy: (s.created_by_name as string | null) ?? null,
      activities: Number(s.activities),
      relationships: Number(s.relationships),
    }));
  });
}

async function versionData(tx: Queryable, projectId: string, version: string): Promise<VersionData> {
  const current = version === CURRENT_VERSION;
  const acts = await tx.query<Record<string, unknown>>(
    current
      ? `select activity_id, activity_name, activity_status, original_duration::float8, remaining_duration::float8, current_start::text, current_finish::text, total_float::float8
         from public.activities where project_id = $1`
      : `select activity_id, activity_name, activity_status, original_duration::float8, remaining_duration::float8, current_start::text, current_finish::text, total_float::float8
         from public.schedule_snapshot_activities where project_id = $1 and snapshot_id = $2`,
    current ? [projectId] : [projectId, version],
  );
  const rels = await tx.query<{ pred: string; succ: string; t: RelationshipType; lag: number }>(
    current
      ? `select p.activity_id as pred, s.activity_id as succ, r.relationship_type as t, r.lag::float8 as lag from public.activity_relationships r
         join public.activities p on p.id = r.predecessor_activity_id join public.activities s on s.id = r.successor_activity_id where r.project_id = $1`
      : `select predecessor_code as pred, successor_code as succ, relationship_type as t, lag::float8 as lag from public.schedule_snapshot_relationships
         where project_id = $1 and snapshot_id = $2`,
    current ? [projectId] : [projectId, version],
  );
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    activities: acts.rows.map((a) => ({
      activityId: String(a.activity_id),
      name: String(a.activity_name),
      status: a.activity_status as ActivityStatus,
      originalDuration: Number(a.original_duration),
      remainingDuration: n(a.remaining_duration),
      currentStart: (a.current_start as string | null) ?? null,
      currentFinish: (a.current_finish as string | null) ?? null,
      totalFloat: n(a.total_float),
    })),
    relationships: rels.rows.map((r) => ({ predecessor: r.pred, successor: r.succ, type: r.t, lag: Number(r.lag) })),
  };
}

export async function compareScheduleVersions(db: Database, user: AppUser, projectId: string, from: string, to: string): Promise<VersionComparison> {
  return withUserTransaction(db, user, async (tx) => compareVersions(await versionData(tx, projectId, from), await versionData(tx, projectId, to)));
}
