/**
 * Writes an import plan to the database. Must run inside the caller's transaction (any error rolls
 * back everything). Order respects foreign keys: WBS → calendars/subcontractors → activities →
 * deletions → relationships → milestones → progress history → raw rows.
 */
import type { Queryable } from "@/lib/db/types";
import type { ImportPlan } from "@/lib/importers/import-plan";
import type { ExistingState } from "@/lib/importers/import-state";
import type { ImportIssue } from "@/lib/importers/import-types";
import { findCycles } from "@/lib/validation/schedule-integrity";

const IDENT = /^[a-z_][a-z0-9_]*$/;

/** Multi-row INSERT with bound parameters, in chunks. Returns the requested column of inserted rows. */
export async function insertRows<T = { id: string }>(
  tx: Queryable,
  table: string,
  rows: ReadonlyArray<Record<string, unknown>>,
  returning = "id",
): Promise<T[]> {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]!);
  for (const c of [table, ...columns, ...returning.split(",").map((x) => x.trim())]) {
    if (!IDENT.test(c)) throw new Error(`Invalid identifier ${c}`);
  }
  const out: T[] = [];
  const chunk = Math.max(1, Math.floor(30000 / columns.length));
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const values = part.map((row) => `(${columns.map((c) => {
      params.push(row[c] ?? null);
      return `$${params.length}`;
    }).join(", ")})`);
    const r = await tx.query<T>(`insert into public.${table} (${columns.join(", ")}) values ${values.join(", ")} returning ${returning}`, params);
    out.push(...r.rows);
  }
  return out;
}

export interface WriteContext {
  projectId: string;
  batchId: string;
  existing: ExistingState;
  issues: readonly ImportIssue[];
}

export interface WriteCounts {
  wbsInserted: number;
  wbsUpdated: number;
  activitiesInserted: number;
  activitiesUpdated: number;
  activitiesDeleted: number;
  relationshipsInserted: number;
  relationshipsUpdated: number;
  relationshipsDeleted: number;
  milestonesInserted: number;
  milestonesUpdated: number;
  progressInserted: number;
  calendarsCreated: number;
  subcontractorsCreated: number;
  rawRows: number;
}

const up = (s: string) => s.trim().toUpperCase();

export async function writeImportPlan(tx: Queryable, plan: ImportPlan, ctx: WriteContext): Promise<WriteCounts> {
  const { projectId, batchId, existing } = ctx;
  const counts: WriteCounts = {
    wbsInserted: 0, wbsUpdated: 0, activitiesInserted: 0, activitiesUpdated: 0, activitiesDeleted: 0,
    relationshipsInserted: 0, relationshipsUpdated: 0, relationshipsDeleted: 0, milestonesInserted: 0,
    milestonesUpdated: 0, progressInserted: 0, calendarsCreated: 0, subcontractorsCreated: 0, rawRows: 0,
  };

  // --- WBS -----------------------------------------------------------------
  const wbsId = new Map(existing.wbs.map((w) => [w.code, w.id]));
  if (plan.rootWbs.create && (plan.rootWbs.fromFile || plan.wbs.some((w) => w.action === "INSERT"))) {
    const [root] = await insertRows(tx, "wbs", [{ project_id: projectId, code: plan.rootWbs.code, name: plan.rootWbs.name, sort_order: 0 }]);
    wbsId.set(plan.rootWbs.code, root!.id);
    counts.wbsInserted++;
  }
  let sort = 0;
  for (const w of plan.wbs) {
    sort++;
    const parentId = w.parentCode ? wbsId.get(w.parentCode) : null;
    if (w.parentCode && !parentId) throw new Error(`Parent WBS ${w.parentCode} not found while writing ${w.code}`);
    if (w.action === "INSERT") {
      const [row] = await insertRows(tx, "wbs", [{ project_id: projectId, parent_id: parentId, code: w.code, name: w.name, sort_order: sort }]);
      wbsId.set(w.code, row!.id);
      counts.wbsInserted++;
    } else if (w.action === "UPDATE") {
      await tx.query("update public.wbs set name = $1, parent_id = $2 where id = $3", [w.name, parentId, w.existingId]);
      counts.wbsUpdated++;
    }
  }

  // --- calendars & subcontractors ---------------------------------------------
  const calendarId = new Map(existing.calendars.map((c) => [up(c.code), c.id]));
  if (plan.calendarsToCreate.length) {
    const hasDefault = existing.calendars.length > 0;
    const rows = await insertRows<{ id: string; code: string }>(
      tx,
      "project_calendars",
      plan.calendarsToCreate.map((c, i) => ({
        project_id: projectId,
        code: c.code,
        name: `${c.code} (created by import)`,
        hours_per_day: c.hoursPerDay,
        work_week: `{${c.workWeek.join(",")}}`,
        is_default: !hasDefault && i === 0,
      })),
      "id, code",
    );
    for (const r of rows) calendarId.set(up(r.code), r.id);
    counts.calendarsCreated = rows.length;
  }
  const contractorId = new Map(existing.subcontractors.map((c) => [up(c.code), c.id]));
  if (plan.subcontractorsToCreate.length) {
    const rows = await insertRows<{ id: string; code: string }>(
      tx,
      "subcontractors",
      plan.subcontractorsToCreate.map((code) => ({ project_id: projectId, code, name: code })),
      "id, code",
    );
    for (const r of rows) contractorId.set(up(r.code), r.id);
    counts.subcontractorsCreated = rows.length;
  }
  const areaId = new Map(existing.areas.map((a) => [a.code, a.id]));
  const systemId = new Map(existing.systems.map((s) => [s.code, s.id]));

  // --- activities ------------------------------------------------------------
  const activityId = new Map(existing.activities.map((a) => [a.activityId, a.id]));
  const toRow = (s: ImportPlan["activities"][number]["state"]) => {
    const wbs = wbsId.get(s.wbsCode);
    if (!wbs) throw new Error(`WBS ${s.wbsCode} not found for activity ${s.activityId}`);
    return {
      wbs_id: wbs,
      activity_name: s.activityName,
      activity_status: s.status,
      activity_type: s.activityType,
      calendar_id: s.calendar ? (calendarId.get(up(s.calendar)) ?? null) : null,
      original_duration: s.originalDuration,
      actual_duration: s.actualDuration,
      remaining_duration: s.remainingDuration,
      baseline_start: s.blStart,
      baseline_finish: s.blFinish,
      current_start: s.currentStart,
      current_finish: s.currentFinish,
      actual_start: s.actualStart,
      actual_finish: s.actualFinish,
      early_start: s.earlyStart,
      early_finish: s.earlyFinish,
      late_start: s.lateStart,
      late_finish: s.lateFinish,
      total_float: s.totalFloat,
      free_float: s.freeFloat,
      physical_percent_complete: s.physicalPct,
      duration_percent_complete: s.durationPct,
      critical_flag_p6: s.criticalFlag,
      responsible_contractor_id: s.responsibleContractor ? (contractorId.get(up(s.responsibleContractor)) ?? null) : null,
      area_id: s.areaCode ? (areaId.get(s.areaCode) ?? null) : null,
      system_id: s.systemCode ? (systemId.get(s.systemCode) ?? null) : null,
      source_import_batch_id: batchId,
    };
  };
  const inserts = plan.activities.filter((a) => a.action === "INSERT");
  const inserted = await insertRows<{ id: string; activity_id: string }>(
    tx,
    "activities",
    inserts.map((a) => ({ project_id: projectId, activity_id: a.activityId, ...toRow(a.state) })),
    "id, activity_id",
  );
  for (const r of inserted) activityId.set(r.activity_id, r.id);
  counts.activitiesInserted = inserted.length;

  for (const a of plan.activities.filter((x) => x.action === "UPDATE")) {
    const row = toRow(a.state);
    const cols = Object.keys(row);
    await tx.query(
      `update public.activities set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} where id = $${cols.length + 1}`,
      [...cols.map((c) => (row as Record<string, unknown>)[c] ?? null), a.existingId],
    );
    counts.activitiesUpdated++;
  }

  // --- explicit deletions (FULL_REFRESH) -----------------------------------------
  const relDeletes = plan.deletions.filter((d) => d.kind === "RELATIONSHIP" && d.selected && d.deletable);
  for (const d of relDeletes) {
    const r = await tx.query("delete from public.activity_relationships where id = $1", [d.existingId]);
    counts.relationshipsDeleted += r.affectedRows ?? 0;
  }
  for (const d of plan.deletions.filter((x) => x.kind === "ACTIVITY" && x.selected && x.deletable)) {
    await tx.query("delete from public.activities where id = $1", [d.existingId]);
    activityId.delete(d.key);
    counts.activitiesDeleted++;
  }

  // --- relationships ------------------------------------------------------------
  const relInserts = plan.relationships.filter((r) => r.action === "INSERT");
  // Defer the per-row loop check to one check of the final network (validated in the plan).
  await tx.exec("set local app.defer_cycle_check = on");
  const relRows = await insertRows(
    tx,
    "activity_relationships",
    relInserts.map((r) => {
      const pred = activityId.get(r.predecessor);
      const succ = activityId.get(r.successor);
      if (!pred || !succ) throw new Error(`Activity not found for relationship ${r.key}`);
      return {
        project_id: projectId,
        predecessor_activity_id: pred,
        successor_activity_id: succ,
        relationship_type: r.type,
        lag: r.lag,
        lag_calendar_id: r.lagCalendar ? (calendarId.get(up(r.lagCalendar)) ?? null) : null,
        source_import_batch_id: batchId,
      };
    }),
  );
  counts.relationshipsInserted = relRows.length;
  for (const r of plan.relationships.filter((x) => x.action === "UPDATE")) {
    await tx.query(
      "update public.activity_relationships set relationship_type = $1, lag = $2, lag_calendar_id = $3, source_import_batch_id = $4 where id = $5",
      [r.type, r.lag, r.lagCalendar ? (calendarId.get(up(r.lagCalendar)) ?? null) : null, batchId, r.existingId],
    );
    counts.relationshipsUpdated++;
  }
  await tx.exec("set local app.defer_cycle_check = off");
  // Re-check the whole stored network (existing + imported logic) for loops: Tarjan, O(N + E).
  const stored = await tx.query<{ p: string; s: string }>(
    "select predecessor_activity_id as p, successor_activity_id as s from public.activity_relationships where project_id = $1",
    [projectId],
  );
  const edges = new Map<string, string[]>();
  for (const r of stored.rows) {
    const list = edges.get(r.p);
    if (list) list.push(r.s);
    else edges.set(r.p, [r.s]);
  }
  const loops = findCycles([...edges.keys()], edges).flat();
  if (loops.length) {
    const codes = await tx.query<{ activity_id: string }>(
      "select activity_id from public.activities where project_id = $1 and id = any($2::uuid[]) order by activity_id",
      [projectId, loops],
    );
    throw new Error(`Logic loop detected after import: ${codes.rows.map((r) => r.activity_id).join(", ")}`);
  }

  // --- milestones -----------------------------------------------------------------
  for (const m of plan.milestones) {
    if (m.action === "UNCHANGED") continue;
    const values = {
      name: m.name,
      wbs_id: m.wbsCode ? (wbsId.get(m.wbsCode) ?? null) : null,
      scheduled_date: m.scheduledDate,
      forecast_date: m.forecastDate,
      actual_date: m.actualDate,
      total_float: m.totalFloat,
      activity_id: m.activityId ? (activityId.get(m.activityId) ?? null) : null,
    };
    if (m.action === "INSERT") {
      await insertRows(tx, "milestones", [{ project_id: projectId, code: m.code, baseline_date: m.baselineDate, ...values }]);
      counts.milestonesInserted++;
    } else {
      const cols = Object.keys(values);
      await tx.query(
        `update public.milestones set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} where id = $${cols.length + 1}`,
        [...cols.map((c) => (values as Record<string, unknown>)[c] ?? null), m.existingId],
      );
      counts.milestonesUpdated++;
    }
  }

  // --- progress history (append-only) ------------------------------------------------
  const periods = await tx.query<{ id: string; period_end: string }>(
    "select id, period_end::text from public.reporting_periods where project_id = $1",
    [projectId],
  );
  const periodByEnd = new Map(periods.rows.map((p) => [p.period_end, p.id]));
  const progressRows = await insertRows(
    tx,
    "progress_updates",
    plan.progress.map((p) => {
      const act = activityId.get(p.activityId);
      if (!act) throw new Error(`Activity ${p.activityId} not found for progress`);
      return {
        project_id: projectId,
        activity_id: act,
        reporting_period_id: periodByEnd.get(p.dataDate) ?? null,
        data_date: p.dataDate,
        revision: p.revision,
        activity_status: p.status,
        physical_percent_complete: p.physicalPct,
        actual_start: p.actualStart,
        actual_finish: p.actualFinish,
        remaining_duration: p.remainingDuration,
        import_batch_id: batchId,
        remarks: p.remarks,
      };
    }),
  );
  counts.progressInserted = progressRows.length;

  // --- raw source rows -----------------------------------------------------------------
  const issuesByRow = new Map<string, ImportIssue[]>();
  for (const i of ctx.issues) {
    if (i.row === null) continue;
    const key = `${i.sheet}\u0000${i.row}`;
    issuesByRow.set(key, [...(issuesByRow.get(key) ?? []), i]);
  }
  const raw = await insertRows(
    tx,
    "import_rows",
    plan.rows.map((r) => {
      const rowIssues = issuesByRow.get(`${r.sheet}\u0000${r.row}`);
      return {
        project_id: projectId,
        import_batch_id: batchId,
        sheet_name: r.sheet,
        row_number: r.row,
        record_type: r.recordType,
        record_key: r.recordKey,
        action: r.action,
        raw: JSON.stringify(r.raw),
        issues: rowIssues ? JSON.stringify(rowIssues.map(({ severity, code, column, field, message }) => ({ severity, code, column, field, message }))) : null,
      };
    }),
  );
  counts.rawRows = raw.length;
  return counts;
}
