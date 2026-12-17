/**
 * Writes of the construction module. Inputs are validated here (shape, ranges, dates); permissions
 * are enforced by the database (RLS + approval trigger), so a hidden button is never the only guard.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { isIsoDate } from "@/lib/domain/dates";
import { WORKFRONT_CONDITIONS } from "@/lib/domain/construction/registers";
import type { QuantityUom, ReadinessStatus, RecoveryStatus, WorkfrontCondition } from "@/lib/types/database";
import { BadRequestError } from "../import/request-validation";
import { CONSTRUCTION_DISCIPLINES } from "./construction-service";

export class ConstructionWriteError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UOMS: readonly QuantityUom[] = ["DI", "INCH_DIA", "TON", "METER", "LOT", "NOS", "M3", "WELD"];

type Json = Record<string, unknown>;
export const obj = (v: unknown): Json => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequestError("Invalid request.");
  return v as Json;
};
export const uuid = (v: unknown, what: string, optional = false): string | null => {
  if (optional && (v === null || v === undefined || v === "")) return null;
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequestError(`${what} is not valid.`);
  return v;
};
export const text = (v: unknown, what: string, max: number, optional = false): string | null => {
  if (optional && (v === null || v === undefined || (typeof v === "string" && v.trim() === ""))) return null;
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new BadRequestError(`${what} is required (max ${max} characters).`);
  return v.trim();
};
export const date = (v: unknown, what: string, optional = false): string | null => {
  if (optional && (v === null || v === undefined || v === "")) return null;
  if (typeof v !== "string" || !isIsoDate(v)) throw new BadRequestError(`${what} must be a date.`);
  return v;
};
export const num = (v: unknown, what: string, opts: { min?: number; max?: number; optional?: boolean; integer?: boolean } = {}): number | null => {
  if (opts.optional && (v === null || v === undefined || v === "")) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new BadRequestError(`${what} must be a number.`);
  if (opts.integer && !Number.isInteger(v)) throw new BadRequestError(`${what} must be a whole number.`);
  if (opts.min !== undefined && v < opts.min) throw new BadRequestError(`${what} must be at least ${opts.min}.`);
  if (opts.max !== undefined && v > opts.max) throw new BadRequestError(`${what} must be at most ${opts.max}.`);
  return v;
};
export const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T => {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new BadRequestError(`${what} is not valid.`);
  return v as T;
};

export async function run<T>(db: Database, user: AppUser, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  try {
    return await withUserTransaction(db, user, fn);
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e.code === "23505") throw new ConstructionWriteError("A record with the same key already exists.");
    if (e.code === "23503") throw new ConstructionWriteError("The record is linked to data that does not exist or cannot be removed.");
    if (e.code === "23514") throw new ConstructionWriteError(`The values are not consistent (${e.message ?? "check constraint"}).`);
    throw error;
  }
}

/** Fails when an UPDATE/DELETE touched nothing (not found or not permitted by RLS). */
export function touched(r: { affectedRows?: number }) {
  if ((r.affectedRows ?? 0) === 0) throw new ConstructionWriteError("Record not found, or you do not have permission to change it.");
}

// ---------------------------------------------------------------------------------------------
// Quantities and progress
// ---------------------------------------------------------------------------------------------
export async function saveQuantity(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Quantity", true);
  const values = [
    uuid(o.activityId, "Activity"),
    text(o.code, "Code", 60),
    text(o.description, "Description", 300),
    oneOf(o.uom, UOMS, "Unit"),
    num(o.plannedQuantity, "Planned quantity", { min: 0.001 }),
    num(o.normManhoursPerUnit, "Norm (MH / unit)", { min: 0.001, optional: true }),
  ];
  return run(db, user, async (tx) => {
    if (id) {
      touched(
        await tx.query(
          "update public.construction_quantities set activity_id = $2, code = $3, description = $4, uom = $5, planned_quantity = $6, norm_manhours_per_unit = $7 where id = $1 and project_id = $8",
          [id, ...values, projectId],
        ),
      );
      return id;
    }
    const r = await tx.query<{ id: string }>(
      "insert into public.construction_quantities (project_id, activity_id, code, description, uom, planned_quantity, norm_manhours_per_unit) values ($1, $2, $3, $4, $5, $6, $7) returning id",
      [projectId, ...values],
    );
    return r.rows[0]!.id;
  });
}

export async function deleteQuantity(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  await run(db, user, async (tx) => touched(await tx.query("delete from public.construction_quantities where id = $1 and project_id = $2", [uuid(id, "Quantity"), projectId])));
}

export async function recordQuantityProgress(db: Database, user: AppUser, projectId: string, body: unknown): Promise<void> {
  const o = obj(body);
  const quantityId = uuid(o.quantityId, "Quantity")!;
  const reportDate = date(o.reportDate, "Date")!;
  const quantity = num(o.quantity, "Quantity", { min: 0 })!;
  const manhours = num(o.manhours, "Manhours", { min: 0, optional: true });
  const remarks = text(o.remarks, "Remarks", 1000, true);
  await run(db, user, async (tx) => {
    const p = (await tx.query<{ d: string | null; planned: number; installed: number }>(
      `select pr.current_data_date::text as d, q.planned_quantity::float8 as planned,
              coalesce((select sum(quantity)::float8 from public.quantity_progress x where x.quantity_id = q.id and x.report_date <> $3), 0) as installed
       from public.construction_quantities q join public.projects pr on pr.id = q.project_id where q.id = $1 and q.project_id = $2`,
      [quantityId, projectId, reportDate],
    )).rows[0];
    if (!p) throw new ConstructionWriteError("Quantity item not found.");
    if (p.d && reportDate > p.d) throw new ConstructionWriteError(`The date ${reportDate} is after the project data date ${p.d}.`);
    if (p.installed + quantity > p.planned * 1.5) {
      throw new ConstructionWriteError(`Cumulative quantity ${p.installed + quantity} would exceed 150 % of the planned quantity ${p.planned}. Revise the planned quantity first.`);
    }
    await tx.query(
      `insert into public.quantity_progress (project_id, quantity_id, report_date, quantity, manhours, remarks) values ($1, $2, $3, $4, $5, $6)
       on conflict (quantity_id, report_date) do update set quantity = excluded.quantity, manhours = excluded.manhours, remarks = excluded.remarks`,
      [projectId, quantityId, reportDate, quantity, manhours, remarks],
    );
  });
}

export async function deleteQuantityProgress(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  await run(db, user, async (tx) => touched(await tx.query("delete from public.quantity_progress where id = $1 and project_id = $2", [uuid(id, "Record"), projectId])));
}

// ---------------------------------------------------------------------------------------------
// Workfront
// ---------------------------------------------------------------------------------------------
export async function saveWorkfrontCheck(db: Database, user: AppUser, projectId: string, body: unknown): Promise<void> {
  const o = obj(body);
  const status = oneOf(o.status, ["READY", "NOT_READY", "NOT_APPLICABLE"] as ReadinessStatus[], "Status");
  const readyDate = status === "READY" ? date(o.readyDate, "Ready date") : null;
  const values = [
    uuid(o.activityId, "Activity"),
    oneOf(o.condition, WORKFRONT_CONDITIONS.map((c) => c.key) as WorkfrontCondition[], "Condition"),
    status,
    date(o.requiredDate, "Required date", true),
    readyDate,
    text(o.responsible, "Responsible", 200, true),
    text(o.remarks, "Remarks", 1000, true),
  ];
  await run(db, user, async (tx) => {
    await tx.query(
      `insert into public.workfront_checks (project_id, activity_id, condition, status, required_date, ready_date, responsible, remarks)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (activity_id, condition) do update set status = excluded.status, required_date = excluded.required_date, ready_date = excluded.ready_date,
         responsible = excluded.responsible, remarks = excluded.remarks`,
      [projectId, ...values],
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Manpower
// ---------------------------------------------------------------------------------------------
export async function saveManpower(db: Database, user: AppUser, projectId: string, body: unknown): Promise<void> {
  const o = obj(body);
  const values = [
    date(o.reportDate, "Report date"),
    uuid(o.disciplineId, "Discipline"),
    uuid(o.areaId, "Area", true),
    uuid(o.contractorId, "Contractor", true),
    num(o.planned, "Planned manpower", { min: 0, integer: true, max: 100000 }),
    num(o.actual, "Actual manpower", { min: 0, integer: true, max: 100000, optional: true }),
    num(o.required, "Required manpower", { min: 0, integer: true, max: 100000, optional: true }),
    num(o.overtimeHours, "Overtime hours", { min: 0, max: 1_000_000, optional: true }),
    text(o.remarks, "Remarks", 1000, true),
  ];
  await run(db, user, async (tx) => {
    const d = (await tx.query<{ d: string | null }>("select current_data_date::text as d from public.projects where id = $1", [projectId])).rows[0]?.d;
    if (d && values[5] !== null && String(values[0]) > d) throw new ConstructionWriteError("Actual manpower cannot be entered after the project data date.");
    const updated = await tx.query(
      `update public.manpower_updates set planned_headcount = $6, actual_headcount = $7, required_headcount = $8, overtime_hours = $9, remarks = $10
       where project_id = $1 and report_date = $2 and discipline_id = $3 and area_id is not distinct from $4 and subcontractor_id is not distinct from $5 and category = 'DIRECT'`,
      [projectId, ...values],
    );
    if ((updated.affectedRows ?? 0) > 0) return;
    await tx.query(
      `insert into public.manpower_updates (project_id, report_date, discipline_id, area_id, subcontractor_id, planned_headcount, actual_headcount, required_headcount, overtime_hours, remarks)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [projectId, ...values],
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Constraints
// ---------------------------------------------------------------------------------------------
const CATEGORIES = ["ENGINEERING", "MATERIAL", "PERMIT", "WORKFRONT", "VENDOR_DATA", "MANPOWER", "EQUIPMENT", "OTHER"] as const;

export async function saveConstraint(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Constraint", true);
  const status = oneOf(o.status, ["OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"] as const, "Status");
  const identified = date(o.identifiedDate, "Identified date")!;
  const required = date(o.requiredDate, "Required date")!;
  const actual = status === "CLOSED" || status === "CANCELLED" ? date(o.actualClearanceDate, "Actual clearance date")! : null;
  if (required < identified) throw new BadRequestError("Required date cannot be before the identified date.");
  if (actual && actual < identified) throw new BadRequestError("Actual clearance date cannot be before the identified date.");
  const impacted = Array.isArray(o.impactedActivityIds) ? o.impactedActivityIds.map((x) => uuid(x, "Impacted activity")!) : [];
  if (impacted.length > 500) throw new BadRequestError("Too many impacted activities.");
  const values = [
    text(o.code, "Constraint ID", 60),
    text(o.title, "Description", 500),
    text(o.description, "Details", 4000, true),
    oneOf(o.category, CATEGORIES, "Category"),
    status,
    oneOf(o.priority, ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const, "Criticality"),
    uuid(o.disciplineId, "Discipline", true),
    uuid(o.areaId, "Area", true),
    text(o.responsible, "Responsible party", 200, true),
    identified,
    required,
    date(o.targetClearanceDate, "Target clearance date", true),
    actual,
    text(o.resolution, "Resolution", 4000, true),
    impacted[0] ?? null,
  ];
  return run(db, user, async (tx) => {
    let constraintId = id;
    if (id) {
      touched(
        await tx.query(
          `update public.constraints set code = $2, title = $3, description = $4, category = $5, status = $6, priority = $7, discipline_id = $8, area_id = $9, owner = $10,
             raised_date = $11, required_date = $12, target_clearance_date = $13, closed_date = $14, resolution = $15, activity_id = $16
           where id = $1 and project_id = $17`,
          [id, ...values, projectId],
        ),
      );
    } else {
      constraintId = (await tx.query<{ id: string }>(
        `insert into public.constraints (project_id, code, title, description, category, status, priority, discipline_id, area_id, owner, raised_date, required_date,
           target_clearance_date, closed_date, resolution, activity_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
        [projectId, ...values],
      )).rows[0]!.id;
    }
    await tx.query("delete from public.constraint_activities where constraint_id = $1 and not (activity_id = any($2::uuid[]))", [constraintId, impacted]);
    for (const activityId of impacted) {
      await tx.query("insert into public.constraint_activities (project_id, constraint_id, activity_id) values ($1, $2, $3) on conflict do nothing", [projectId, constraintId, activityId]);
    }
    return constraintId!;
  });
}

// ---------------------------------------------------------------------------------------------
// Recovery plan
// ---------------------------------------------------------------------------------------------
export async function saveRecoveryAction(db: Database, user: AppUser, projectId: string, body: unknown): Promise<string> {
  const o = obj(body);
  const id = uuid(o.id, "Recovery action", true);
  const status = oneOf(o.status, ["PROPOSED", "APPROVED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as RecoveryStatus[], "Status");
  const activityId = uuid(o.activityId, "Activity", true);
  const wbsId = uuid(o.wbsId, "WBS", true);
  if (!activityId && !wbsId) throw new BadRequestError("Link the recovery action to an activity or a WBS element.");
  const original = date(o.originalFinish, "Original finish")!;
  const revised = date(o.revisedFinish, "Revised finish")!;
  const values = [
    text(o.code, "Recovery ID", 60),
    activityId,
    wbsId,
    text(o.action, "Recovery action", 2000),
    original,
    revised,
    num(o.requiredManpower, "Required manpower", { min: 0, integer: true, optional: true }),
    text(o.requiredEquipment, "Required equipment", 500, true),
    num(o.targetProductivity, "Target productivity", { min: 0.001, optional: true }),
    o.productivityUom ? oneOf(o.productivityUom, UOMS, "Productivity unit") : null,
    text(o.responsible, "Responsible party", 200),
    date(o.dueDate, "Due date", true),
    text(o.remarks, "Remarks", 2000, true),
  ];
  return run(db, user, async (tx) => {
    if (id) {
      const current = (await tx.query<{ status: RecoveryStatus }>("select status from public.recovery_actions where id = $1 and project_id = $2", [id, projectId])).rows[0];
      if (!current) throw new ConstructionWriteError("Recovery action not found.");
      if (status === "APPROVED" && current.status !== "APPROVED") throw new BadRequestError("Use the Approve action to approve a recovery action.");
      if (current.status === "PROPOSED" && (status === "IN_PROGRESS" || status === "COMPLETED")) throw new BadRequestError("A proposed recovery action must be approved before it starts.");
      touched(
        await tx.query(
          `update public.recovery_actions set code = $2, activity_id = $3, wbs_id = $4, action = $5, original_finish = $6, revised_finish = $7, required_manpower = $8,
             required_equipment = $9, target_productivity = $10, productivity_uom = $11, responsible = $12, due_date = $13, remarks = $14, status = $15
           where id = $1 and project_id = $16`,
          [id, ...values, status, projectId],
        ),
      );
      return id;
    }
    if (status !== "PROPOSED") throw new BadRequestError("A new recovery action starts as PROPOSED.");
    return (await tx.query<{ id: string }>(
      `insert into public.recovery_actions (project_id, code, activity_id, wbs_id, action, original_finish, revised_finish, required_manpower, required_equipment,
         target_productivity, productivity_uom, responsible, due_date, remarks, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'PROPOSED') returning id`,
      [projectId, ...values],
    )).rows[0]!.id;
  });
}

export async function approveRecoveryAction(db: Database, user: AppUser, projectId: string, id: string): Promise<void> {
  await run(db, user, async (tx) =>
    touched(
      await tx.query(
        "update public.recovery_actions set status = 'APPROVED', approved_by = auth.uid(), approved_by_name = $3, approved_at = now() where id = $1 and project_id = $2 and status = 'PROPOSED'",
        [uuid(id, "Recovery action"), projectId, user.name],
      ),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// Disciplines
// ---------------------------------------------------------------------------------------------
export async function addStandardDisciplines(db: Database, user: AppUser, projectId: string): Promise<number> {
  return run(db, user, async (tx) => {
    let added = 0;
    const max = (await tx.query<{ m: number }>("select coalesce(max(sort_order), 0)::int as m from public.disciplines where project_id = $1", [projectId])).rows[0]!.m;
    for (const [i, d] of CONSTRUCTION_DISCIPLINES.entries()) {
      const r = await tx.query(
        `insert into public.disciplines (project_id, code, name, phase, sort_order) values ($1, $2, $3, 'CONSTRUCTION', $4) on conflict (project_id, code) do nothing`,
        [projectId, d.code, d.name, max + i + 1],
      );
      added += r.affectedRows ?? 0;
    }
    return added;
  });
}
