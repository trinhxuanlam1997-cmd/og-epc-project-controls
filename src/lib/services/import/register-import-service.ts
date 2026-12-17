/**
 * "Site & register data" Excel import: inspect → preview (validate, nothing written) → commit
 * (re-validated, one transaction, import batch + raw rows, rollback on any error). The rules are
 * those of manual entry (see register-plan.ts); the database checks them again (constraints,
 * triggers, RLS) under the user's identity.
 */
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { readWorkbook, type WorkbookData } from "@/lib/importers/excel-reader";
import type { ImportIssue } from "@/lib/importers/import-types";
import { buildRegisterPlan, type RegisterOp, type RegisterPlanResult, type RegisterState } from "@/lib/importers/register/register-plan";
import { inspectRegisterWorkbook, parseRegisterSheets, type RegisterSheetInfo, type RegisterSheetSelection } from "@/lib/importers/register/register-pipeline";
import { REGISTER_SHEET_DEFS, type RegisterAccess, type RegisterSheetType } from "@/lib/importers/register/register-sheets";
import type { MaterialMovement } from "@/lib/domain/materials/material-readiness";
import type { MaterialTransactionKind, RiskStatus } from "@/lib/types/database";
import { insertRows } from "./import-writer";
import { sha256 } from "./import-service";
import { ProjectNotFoundError } from "./schedule-state-repository";

export interface RegisterImportRequest {
  projectId: string;
  fileName: string;
  selections: RegisterSheetSelection[];
  notes?: string | null;
}

export interface RegisterInspectResult {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheets: RegisterSheetInfo[];
}

export interface RegisterPreviewResult extends Omit<RegisterPlanResult, "ops" | "rows"> {
  fileHash: string;
  dataDate: string | null;
  stateToken: string;
}

export type RegisterCommitResult =
  | { ok: true; batchId: string; summary: RegisterPlanResult["summary"]; sheets: RegisterPlanResult["sheets"] }
  | { ok: false; batchId: string | null; reason: "VALIDATION" | "STALE" | "FAILED"; message: string; issues: ImportIssue[] };

/** Permissions needed by the selected sheets (checked by the API before the service is called). */
export function registerAccessNeeded(selections: readonly RegisterSheetSelection[]): RegisterAccess[] {
  return [...new Set(selections.map((s) => REGISTER_SHEET_DEFS[s.type].access))];
}

export async function inspectRegisterFile(fileName: string, bytes: Uint8Array): Promise<RegisterInspectResult> {
  const workbook = await readWorkbook(bytes);
  return { fileName, fileSize: bytes.byteLength, fileHash: sha256(bytes), sheets: inspectRegisterWorkbook(workbook) };
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------
async function loadRegisterState(tx: Queryable, projectId: string): Promise<RegisterState> {
  const p = (await tx.query<{ d: string | null }>("select current_data_date::text as d from public.projects where id = $1", [projectId])).rows[0];
  if (!p) throw new ProjectNotFoundError("Project not found or you are not a member of it.");
  const q = <T extends Record<string, unknown>>(sql: string) => tx.query<T>(sql, [projectId]).then((r) => r.rows);
  const [acts, disc, areas, subs, quantities, qp, manpower, site, equipment, materials, movements, risks] = await Promise.all([
    q<{ id: string; activity_id: string }>("select id, activity_id from public.activities where project_id = $1"),
    q<{ id: string; code: string; name: string }>("select id, code, name from public.disciplines where project_id = $1"),
    q<{ id: string; code: string }>("select id, code from public.areas where project_id = $1"),
    q<{ id: string; code: string; name: string }>("select id, code, name from public.subcontractors where project_id = $1"),
    q<{ id: string; code: string; planned: number }>("select id, code, planned_quantity::float8 as planned from public.construction_quantities where project_id = $1"),
    q<{ quantity_id: string; d: string; quantity: number }>("select quantity_id, report_date::text as d, quantity::float8 as quantity from public.quantity_progress where project_id = $1"),
    q<{ k: string }>(
      "select report_date::text || '|' || coalesce(discipline_id::text, '') || '|' || coalesce(area_id::text, '') || '|' || coalesce(subcontractor_id::text, '') as k from public.manpower_updates where project_id = $1 and category = 'DIRECT'",
    ),
    q<{ d: string; status: "DRAFT" | "CONFIRMED" }>("select report_date::text as d, status::text as status from public.daily_site_records where project_id = $1"),
    q<{ k: string }>("select report_date::text || '|' || lower(equipment_type) || '|' || coalesce(subcontractor_id::text, '') as k from public.equipment_daily where project_id = $1"),
    q<{ id: string; code: string; required: number }>("select id, code, required_quantity::float8 as required from public.material_items where project_id = $1"),
    q<{ id: string; material_id: string; kind: MaterialTransactionKind; d: string; quantity: number; reverses_id: string | null; reference: string | null }>(
      "select id, material_id, kind::text as kind, transaction_date::text as d, quantity::float8 as quantity, reverses_id, reference from public.material_transactions where project_id = $1",
    ),
    q<Record<string, unknown>>(
      `select r.id, r.code, r.probability, r.impact, r.status::text as status, r.schedule_impact_days::float8 as days, r.cost_impact::float8 as cost, r.identified_date::text as identified,
              (select max(v.review_date)::text from public.risk_reviews v where v.risk_id = r.id) as last_review
       from public.risks r where r.project_id = $1`,
    ),
  ]);
  const byQuantity = new Map<string, Map<string, number>>();
  for (const r of qp) byQuantity.set(r.quantity_id, (byQuantity.get(r.quantity_id) ?? new Map()).set(r.d, r.quantity));
  const movementsBy = new Map<string, Array<MaterialMovement & { reference: string | null }>>();
  for (const m of movements) movementsBy.set(m.material_id, [...(movementsBy.get(m.material_id) ?? []), { id: m.id, kind: m.kind, date: m.d, quantity: m.quantity, reversesId: m.reverses_id, reference: m.reference }]);
  return {
    dataDate: p.d,
    activities: new Map(acts.map((a) => [a.activity_id, { id: a.id }])),
    disciplines: disc,
    areas,
    contractors: subs,
    quantities: new Map(quantities.map((x) => [x.code, { id: x.id, planned: x.planned, byDate: byQuantity.get(x.id) ?? new Map() }])),
    manpowerKeys: new Set(manpower.map((m) => m.k)),
    siteRecords: new Map(site.map((s) => [s.d, s.status])),
    equipmentKeys: new Set(equipment.map((e) => e.k)),
    materials: new Map(materials.map((m) => [m.code, { id: m.id, required: m.required, movements: movementsBy.get(m.id) ?? [] }])),
    risks: new Map(
      risks.map((r) => [
        String(r.code),
        {
          id: String(r.id),
          probability: Number(r.probability),
          impact: Number(r.impact),
          status: r.status as RiskStatus,
          scheduleImpactDays: r.days === null ? null : Number(r.days),
          costImpact: r.cost === null ? null : Number(r.cost),
          identifiedDate: String(r.identified),
          lastReviewDate: (r.last_review as string | null) ?? null,
        },
      ]),
    ),
  };
}

/** Changes when any record an import may touch changes (preview → commit guard). */
async function registerStateToken(tx: Queryable, projectId: string): Promise<string> {
  const tables = ["quantity_progress", "manpower_updates", "daily_site_records", "equipment_daily", "material_items", "material_transactions", "risks", "risk_reviews", "construction_quantities", "activities"];
  const parts = await Promise.all(
    tables.map((t) => tx.query<{ v: string }>(`select count(*)::text || ':' || coalesce(max(updated_at)::text, '') as v from public.${t} where project_id = $1`, [projectId]).then((r) => r.rows[0]!.v)),
  );
  const dd = (await tx.query<{ d: string | null }>("select current_data_date::text as d from public.projects where id = $1", [projectId])).rows[0]?.d ?? "";
  return sha256(new TextEncoder().encode([dd, ...parts].join("|")));
}

function planFor(workbook: WorkbookData, selections: readonly RegisterSheetSelection[], state: RegisterState): RegisterPlanResult {
  const parsed = parseRegisterSheets(workbook, selections);
  const result = buildRegisterPlan({ state, sheets: parsed.sheets, parseIssues: parsed.issues });
  if (selections.length === 0) {
    result.issues.push({ severity: "ERROR", code: "NO_SHEET", sheet: "", row: null, column: null, field: null, value: null, recordKey: null, message: "Select at least one sheet to import." });
    result.summary.errorCount++;
    result.canCommit = false;
  }
  return result;
}

export async function previewRegisterImport(db: Database, user: AppUser, request: RegisterImportRequest, bytes: Uint8Array): Promise<RegisterPreviewResult> {
  const workbook = await readWorkbook(bytes);
  return withUserTransaction(db, user, async (tx) => {
    const state = await loadRegisterState(tx, request.projectId);
    const { ops: _ops, rows: _rows, ...result } = planFor(workbook, request.selections, state);
    void _ops;
    void _rows;
    return { ...result, fileHash: sha256(bytes), dataDate: state.dataDate, stateToken: await registerStateToken(tx, request.projectId) };
  });
}

class RegisterValidationFailed extends Error {}
class RegisterStaleError extends Error {}
const MAX_REPORTED_ISSUES = 2000;

export async function commitRegisterImport(db: Database, user: AppUser, request: RegisterImportRequest, bytes: Uint8Array, stateToken: string): Promise<RegisterCommitResult> {
  const workbook = await readWorkbook(bytes);
  const fileHash = sha256(bytes);
  const target = request.selections.length > 0 && request.selections.every((s) => s.type === "MANPOWER") ? "MANPOWER" : "REGISTER";
  let plan: RegisterPlanResult | null = null;
  let dataDate: string | null = null;
  const metadata = (extra: Record<string, unknown> = {}) => ({
    kind: "SITE_REGISTER",
    importedByName: user.name,
    sheets: request.selections.map((s) => ({ sheet: s.sheetName, type: s.type, mapping: s.mapping })),
    ...extra,
  });
  try {
    return await withUserTransaction(db, user, async (tx) => {
      await tx.query("select pg_advisory_xact_lock(hashtext($1))", [request.projectId]);
      if ((await registerStateToken(tx, request.projectId)) !== stateToken) throw new RegisterStaleError("The project data changed after the preview. Validate the file again before importing.");
      const state = await loadRegisterState(tx, request.projectId);
      dataDate = state.dataDate;
      plan = planFor(workbook, request.selections, state);
      if (!plan.canCommit) throw new RegisterValidationFailed();
      const batchId = (
        await tx.query<{ id: string }>(
          `insert into public.import_batches (project_id, source_type, target, file_name, file_hash, file_size_bytes, data_date, status, total_rows, valid_rows, error_count, warning_count, notes, metadata)
           values ($1, 'EXCEL', $2, $3, $4, $5, $6, 'VALIDATED', $7, $8, 0, $9, $10, $11) returning id`,
          [request.projectId, target, request.fileName, fileHash, bytes.byteLength, state.dataDate, plan.summary.totalRows, plan.ops.length, plan.summary.warningCount, request.notes ?? null, JSON.stringify(metadata())],
        )
      ).rows[0]!.id;
      await writeRegisterOps(tx, request.projectId, batchId, plan.ops, user);
      const issuesByRow = new Map<string, ImportIssue[]>();
      for (const i of plan.issues) if (i.row !== null) issuesByRow.set(`${i.sheet}\u0000${i.row}`, [...(issuesByRow.get(`${i.sheet}\u0000${i.row}`) ?? []), i]);
      await insertRows(
        tx,
        "import_rows",
        plan.rows.map((r) => {
          const rowIssues = issuesByRow.get(`${r.sheet}\u0000${r.row}`);
          return {
            project_id: request.projectId,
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
      await tx.query("update public.import_batches set status = 'COMMITTED', completed_at = now(), validation_report = $2, metadata = $3 where id = $1", [
        batchId,
        JSON.stringify({ summary: plan.summary, issues: plan.issues.slice(0, MAX_REPORTED_ISSUES) }),
        JSON.stringify(metadata({ summary: plan.summary, sheetsSummary: plan.sheets })),
      ]);
      return { ok: true as const, batchId, summary: plan.summary, sheets: plan.sheets };
    });
  } catch (error) {
    const p = plan as RegisterPlanResult | null;
    const reason = error instanceof RegisterValidationFailed ? "VALIDATION" : error instanceof RegisterStaleError ? "STALE" : "FAILED";
    const message = reason === "VALIDATION" ? `Import refused: ${p?.summary.errorCount ?? 0} error(s) found during final validation.` : (error as Error).message;
    let batchId: string | null = null;
    if (reason !== "STALE") {
      batchId = await withUserTransaction(db, user, async (tx) =>
        (
          await tx.query<{ id: string }>(
            `insert into public.import_batches (project_id, source_type, target, file_name, file_hash, file_size_bytes, data_date, status, total_rows, valid_rows, error_count, warning_count, error_message, validation_report, metadata, completed_at)
             values ($1, 'EXCEL', $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12, $13, now()) returning id`,
            [
              request.projectId,
              target,
              request.fileName,
              fileHash,
              bytes.byteLength,
              dataDate,
              p?.summary.errorCount ? "FAILED" : "ROLLED_BACK",
              p?.summary.totalRows ?? 0,
              p?.summary.errorCount ?? 0,
              p?.summary.warningCount ?? 0,
              message,
              p ? JSON.stringify({ summary: p.summary, issues: p.issues.slice(0, MAX_REPORTED_ISSUES) }) : null,
              JSON.stringify(metadata()),
            ],
          )
        ).rows[0]?.id ?? null,
      ).catch(() => null);
    }
    return { ok: false, batchId, reason, message, issues: p?.issues ?? [] };
  }
}

/** Applies the operations in plan order (materials before their movements). */
async function writeRegisterOps(tx: Queryable, projectId: string, batchId: string, ops: readonly RegisterOp[], user: AppUser): Promise<void> {
  const materialIds = new Map<string, string>(
    (await tx.query<{ id: string; code: string }>("select id, code from public.material_items where project_id = $1", [projectId])).rows.map((r) => [r.code, r.id]),
  );
  for (const op of ops) {
    switch (op.type) {
      case "QUANTITY_PROGRESS":
        await tx.query(
          `insert into public.quantity_progress (project_id, quantity_id, report_date, quantity, manhours, remarks) values ($1, $2, $3, $4, $5, $6)
           on conflict (quantity_id, report_date) do update set quantity = excluded.quantity, manhours = excluded.manhours, remarks = excluded.remarks`,
          [projectId, op.quantityId, op.reportDate, op.quantity, op.manhours, op.remarks],
        );
        break;
      case "MANPOWER": {
        const values = [projectId, op.reportDate, op.disciplineId, op.areaId, op.contractorId, op.planned, op.actual, op.required, op.overtimeHours, op.remarks];
        const updated = await tx.query(
          `update public.manpower_updates set planned_headcount = $6, actual_headcount = $7, required_headcount = $8, overtime_hours = $9, remarks = $10
           where project_id = $1 and report_date = $2 and discipline_id = $3 and area_id is not distinct from $4 and subcontractor_id is not distinct from $5 and category = 'DIRECT'`,
          values,
        );
        if ((updated.affectedRows ?? 0) === 0) {
          await tx.query(
            `insert into public.manpower_updates (project_id, report_date, discipline_id, area_id, subcontractor_id, planned_headcount, actual_headcount, required_headcount, overtime_hours, remarks, import_batch_id)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [...values, batchId],
          );
        }
        break;
      }
      case "SITE_RECORDS":
        await tx.query(
          `insert into public.daily_site_records (project_id, report_date, weather, manhours_worked, lti_count, recordable_count, first_aid_count, near_miss_count,
             hse_observations, toolbox_talks, permits_issued, hse_remarks, site_remarks)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           on conflict (project_id, report_date) do update set weather = excluded.weather, manhours_worked = excluded.manhours_worked, lti_count = excluded.lti_count,
             recordable_count = excluded.recordable_count, first_aid_count = excluded.first_aid_count, near_miss_count = excluded.near_miss_count,
             hse_observations = excluded.hse_observations, toolbox_talks = excluded.toolbox_talks, permits_issued = excluded.permits_issued,
             hse_remarks = excluded.hse_remarks, site_remarks = excluded.site_remarks`,
          [projectId, op.reportDate, op.weather, op.manhoursWorked, op.lti, op.recordable, op.firstAid, op.nearMiss, op.observations, op.toolboxTalks, op.permits, op.hseRemarks, op.siteRemarks],
        );
        break;
      case "EQUIPMENT": {
        const values = [projectId, op.reportDate, op.equipmentType, op.description, op.contractorId, op.planned, op.onSite, op.working, op.breakdown, op.hours, op.remarks];
        const updated = await tx.query(
          `update public.equipment_daily set equipment_type = $3, description = $4, planned_count = $6, on_site_count = $7, working_count = $8, breakdown_count = $9, working_hours = $10, remarks = $11
           where project_id = $1 and report_date = $2 and lower(equipment_type) = lower($3) and subcontractor_id is not distinct from $5`,
          values,
        );
        if ((updated.affectedRows ?? 0) === 0) {
          await tx.query(
            `insert into public.equipment_daily (project_id, report_date, equipment_type, description, subcontractor_id, planned_count, on_site_count, working_count, breakdown_count, working_hours, remarks)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            values,
          );
        }
        break;
      }
      case "MATERIAL_ITEMS": {
        const values = [op.activityId, op.code, op.description, op.category, op.uom, op.requiredQuantity, op.needDate, op.supplier, op.poNumber, op.poDate, op.eta, op.remarks];
        if (op.existingId) {
          await tx.query(
            `update public.material_items set activity_id = $2, code = $3, description = $4, category = $5, uom = $6, required_quantity = $7, need_date = $8, supplier = $9,
               po_number = $10, po_date = $11, eta = $12, remarks = $13 where id = $1 and project_id = $14`,
            [op.existingId, ...values, projectId],
          );
        } else {
          const id = (
            await tx.query<{ id: string }>(
              `insert into public.material_items (activity_id, code, description, category, uom, required_quantity, need_date, supplier, po_number, po_date, eta, remarks, project_id)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
              [...values, projectId],
            )
          ).rows[0]!.id;
          materialIds.set(op.code, id);
        }
        break;
      }
      case "MATERIAL_MOVEMENTS": {
        const materialId = materialIds.get(op.materialCode);
        if (!materialId) throw new Error(`Material item ${op.materialCode} not found.`);
        await tx.query(
          "insert into public.material_transactions (project_id, material_id, kind, transaction_date, quantity, reference, remarks) values ($1, $2, $3, $4, $5, $6, $7)",
          [projectId, materialId, op.kind, op.date, op.quantity, op.reference, op.remarks],
        );
        break;
      }
      case "RISKS": {
        const values = [
          op.code, op.title, op.category, op.cause, op.effect, op.probability, op.impact, op.status, op.response, op.mitigationPlan, op.owner,
          op.activityId, op.disciplineId, op.areaId, op.identifiedDate, op.targetDate, op.closedDate, op.scheduleImpactDays, op.costImpact,
        ];
        let riskId = op.existingId;
        if (riskId) {
          await tx.query(
            `update public.risks set code = $2, title = $3, category = $4, cause = $5, effect = $6, probability = $7, impact = $8, status = $9, response_strategy = $10,
               mitigation_plan = $11, owner = $12, activity_id = $13, discipline_id = $14, area_id = $15, identified_date = $16, target_date = $17, closed_date = $18,
               schedule_impact_days = $19, cost_impact = $20 where id = $1 and project_id = $21`,
            [riskId, ...values, projectId],
          );
        } else {
          riskId = (
            await tx.query<{ id: string }>(
              `insert into public.risks (code, title, category, cause, effect, probability, impact, status, response_strategy, mitigation_plan, owner, activity_id, discipline_id, area_id,
                 identified_date, target_date, closed_date, schedule_impact_days, cost_impact, project_id)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) returning id`,
              [...values, projectId],
            )
          ).rows[0]!.id;
        }
        if (op.review) {
          await tx.query(
            `insert into public.risk_reviews (project_id, risk_id, review_date, probability, impact, status, schedule_impact_days, cost_impact, notes, reviewed_by_name)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [projectId, riskId, op.review.date, op.probability, op.impact, op.status, op.scheduleImpactDays, op.costImpact, op.existingId ? "Re-assessed (Excel import)" : "Initial assessment (Excel import)", user.name],
          );
        }
        break;
      }
    }
  }
}

export type { RegisterSheetType };
