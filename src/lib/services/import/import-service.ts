/**
 * Schedule import orchestration (Excel .xlsx or Primavera P6 .xer / .xml): inspect → preview
 * (validate + diff, nothing written) → commit (re-validated, one transaction, batch history).
 * Runs under the user's RLS identity. A P6 file is converted into the template sheets first.
 */
import { createHash } from "node:crypto";
import { withUserTransaction, type AppUser, type Database, type Queryable } from "@/lib/db";
import { readWorkbook, type WorkbookData } from "@/lib/importers/excel-reader";
import { convertP6, type P6Conversion, type P6ProjectSummary } from "@/lib/importers/p6/p6-convert";
import type { P6Data } from "@/lib/importers/p6/p6-types";
import { fileKindOf, p6Selections, readP6, readScheduleSource, type ScheduleFileKind } from "@/lib/importers/schedule-source";
import { buildImportPlan, importTargetOf, type ImportPlanResult } from "@/lib/importers/import-plan";
import { inspectWorkbook, parseSelectedSheets, suggestDataDate, type SheetInfo, type SheetSelection } from "@/lib/importers/import-pipeline";
import type { ImportIssue, ImportMode } from "@/lib/importers/import-types";
import type { IsoDate } from "@/lib/types/project";
import { IMPORT_MODES } from "@/lib/importers/import-types";
import { captureSnapshot } from "../schedule/snapshot-service";
import { writeImportPlan, type WriteCounts } from "./import-writer";
import { p6CalendarIssues, writeP6Extras, type P6WriteCounts } from "./p6-writer";
import { loadExistingState, scheduleStateToken } from "./schedule-state-repository";

export interface ImportRequest {
  projectId: string;
  dataDate: IsoDate;
  mode: ImportMode;
  fileName: string;
  selections: SheetSelection[];
  selectedDeletions?: { activities?: string[]; relationships?: string[] };
  /** P6 baseline the BL columns were taken from (e.g. "BL1"), recorded on the batch. */
  baselineSource?: string | null;
  /** P6 project ID to import when the P6 file holds several projects. */
  p6Project?: string | null;
  notes?: string | null;
}

export interface InspectResult {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheets: SheetInfo[];
  suggestedDataDate: IsoDate | null;
  fileKind: ScheduleFileKind;
  /** P6 files: projects in the file, the selected one, calendars and conversion notes. */
  p6: {
    format: "XER" | "XML";
    projects: P6ProjectSummary[];
    project: P6ProjectSummary;
    calendars: Array<{ code: string; workWeek: number[]; hoursPerDay: number; holidays: number; workingExceptions: number }>;
    notes: ImportIssue[];
  } | null;
}

export interface PreviewResult extends ImportPlanResult {
  fileHash: string;
  stateToken: string;
}

export type CommitResult =
  | { ok: true; batchId: string; counts: WriteCounts & Partial<P6WriteCounts>; summary: ImportPlanResult["summary"] }
  | { ok: false; batchId: string | null; reason: "VALIDATION" | "STALE" | "FAILED"; message: string; issues: ImportIssue[] };

export class StaleImportError extends Error {}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function inspectFile(fileName: string, bytes: Uint8Array, p6Project: string | null = null): Promise<InspectResult> {
  const source = await readScheduleSource(fileName, bytes, { p6Project, rootWbsCode: "", mode: "INITIAL_IMPORT" });
  const sheets = inspectWorkbook(source.workbook);
  const p6 = source.p6;
  return {
    fileName,
    fileSize: bytes.byteLength,
    fileHash: sha256(bytes),
    sheets,
    suggestedDataDate: p6 ? p6.dataDate : suggestDataDate(source.workbook, sheets),
    fileKind: source.kind,
    p6: p6
      ? {
          format: p6.format,
          projects: p6.projects,
          project: p6.project,
          calendars: p6.calendars.map((c) => ({ code: c.code, workWeek: c.workWeek, hoursPerDay: c.hoursPerDay, holidays: c.nonWorkingDates.length, workingExceptions: c.workingDates.length })),
          notes: p6.issues.filter((i) => i.row === null),
        }
      : null,
  };
}

/** File read once per request, outside the transaction (P6 conversion needs the project, inside). */
interface LoadedFile {
  kind: ScheduleFileKind;
  workbook: WorkbookData | null;
  p6Data: P6Data | null;
}

async function loadFile(fileName: string, bytes: Uint8Array): Promise<LoadedFile> {
  const kind = fileKindOf(fileName) ?? "EXCEL";
  if (kind === "EXCEL") return { kind, workbook: await readWorkbook(bytes), p6Data: null };
  return { kind, workbook: null, p6Data: readP6(kind, bytes) };
}

interface PlannedImport {
  result: ImportPlanResult;
  p6: P6Conversion | null;
}

async function planFor(tx: Queryable, request: ImportRequest, file: LoadedFile, fileHash: string): Promise<PlannedImport> {
  const existing = await loadExistingState(tx, request.projectId);
  let workbook = file.workbook;
  let selections = request.selections;
  let p6: P6Conversion | null = null;
  if (file.p6Data) {
    const roots = existing.wbs.filter((w) => w.parentCode === null);
    const root = roots.find((w) => w.code === existing.projectCode) ?? roots[0];
    p6 = convertP6(file.p6Data, { projectCode: request.p6Project ?? null, rootWbsCode: root?.code ?? existing.projectCode, mode: request.mode });
    workbook = p6.workbook;
    selections = p6Selections(workbook, request.selections);
  }
  const parsed = parseSelectedSheets(workbook!, selections, request.mode);
  const result = buildImportPlan({
    mode: request.mode,
    dataDate: request.dataDate,
    fileHash,
    existing,
    sheets: parsed.sheets,
    selectedDeletions: request.selectedDeletions,
  });
  const extra = [...(p6 ? [...p6.issues, ...p6CalendarIssues(p6, existing)] : []), ...parsed.issues];
  if (extra.length === 0) return { result, p6 };
  const issues = [...extra, ...result.issues];
  const errors = issues.filter((i) => i.severity === "ERROR").length;
  const warnings = issues.length - errors;
  return {
    result: { ...result, issues, canCommit: result.canCommit && errors === 0, summary: { ...result.summary, errorCount: errors, warningCount: warnings } },
    p6,
  };
}

/** Validates and compares the file with the project. Writes nothing. */
export async function previewImport(db: Database, user: AppUser, request: ImportRequest, bytes: Uint8Array): Promise<PreviewResult> {
  const file = await loadFile(request.fileName, bytes);
  const fileHash = sha256(bytes);
  return withUserTransaction(db, user, async (tx) => {
    const stateToken = await scheduleStateToken(tx, request.projectId);
    const { result } = await planFor(tx, request, file, fileHash);
    return { ...result, fileHash, stateToken };
  });
}

const MAX_REPORTED_ISSUES = 2000;

/**
 * Commits the import in one transaction. The file is validated again; the commit is refused when
 * the project changed since the preview (stateToken) or when any ERROR remains. A failed import
 * leaves no data and is recorded as a FAILED batch.
 */
export async function commitImport(
  db: Database,
  user: AppUser,
  request: ImportRequest,
  bytes: Uint8Array,
  stateToken: string,
): Promise<CommitResult> {
  const file = await loadFile(request.fileName, bytes);
  const fileHash = sha256(bytes);
  const sourceType = file.kind;
  let lastPlan: ImportPlanResult | null = null;
  let p6Info: Record<string, unknown> | null = null;
  const metadata = (extra: Record<string, unknown> = {}) => ({
    mode: request.mode,
    importedByName: user.name,
    baselineSource: request.baselineSource ?? null,
    sheets: request.selections.map((s) => ({ sheet: s.sheetName, type: s.type, mapping: s.mapping })),
    selectedDeletions: request.selectedDeletions ?? null,
    ...(p6Info ? { p6: p6Info } : {}),
    ...extra,
  });

  try {
    return await withUserTransaction(db, user, async (tx) => {
      await tx.query("select pg_advisory_xact_lock(hashtext($1))", [request.projectId]);
      const token = await scheduleStateToken(tx, request.projectId);
      if (token !== stateToken) {
        throw new StaleImportError("The project schedule changed after the preview. Validate the file again before importing.");
      }
      const { result, p6 } = await planFor(tx, request, file, fileHash);
      lastPlan = result;
      if (p6) p6Info = { format: p6.format, project: p6.project.code, projectName: p6.project.name, p6DataDate: p6.dataDate, calendars: p6.calendars.map((c) => c.code) };
      if (!result.canCommit) throw new ImportValidationFailed(result);

      const batch = await tx.query<{ id: string }>(
        `insert into public.import_batches
           (project_id, source_type, target, import_mode, file_name, file_hash, file_size_bytes, data_date, status,
            total_rows, valid_rows, error_count, warning_count, notes, metadata)
         values ($1, $13, $2, $3, $4, $5, $6, $7, 'VALIDATED', $8, $9, 0, $10, $11, $12)
         returning id`,
        [
          request.projectId,
          importTargetOf(request.mode),
          request.mode,
          request.fileName,
          fileHash,
          bytes.byteLength,
          request.dataDate,
          result.summary.totalRows,
          result.summary.totalRows - result.summary.invalidRecords,
          result.summary.warningCount,
          request.notes ?? null,
          JSON.stringify(metadata()),
          sourceType,
        ],
      );
      const batchId = batch.rows[0]!.id;
      const existing = await loadExistingState(tx, request.projectId);
      const planCounts = await writeImportPlan(tx, result.plan, { projectId: request.projectId, batchId, existing, issues: result.issues });
      const counts: WriteCounts & Partial<P6WriteCounts> = p6 ? { ...planCounts, ...(await writeP6Extras(tx, { projectId: request.projectId, batchId, conversion: p6 })) } : planCounts;
      await tx.query("select app.advance_project_data_date($1, $2)", [request.projectId, request.dataDate]);
      // Keep this schedule as a version for comparison (Phase 6).
      const modeLabel = IMPORT_MODES.find((m) => m.mode === request.mode)?.label ?? request.mode;
      await captureSnapshot(tx, request.projectId, `${modeLabel} – ${request.fileName} (data date ${request.dataDate})`, "IMPORT", { importBatchId: batchId, createdByName: user.name });
      await tx.query(
        `update public.import_batches
            set status = 'COMMITTED', completed_at = now(), validation_report = $2, metadata = $3
          where id = $1`,
        [
          batchId,
          JSON.stringify({ summary: result.summary, issues: result.issues.slice(0, MAX_REPORTED_ISSUES) }),
          JSON.stringify(metadata({ summary: result.summary, counts })),
        ],
      );
      return { ok: true as const, batchId, counts, summary: result.summary };
    });
  } catch (error) {
    const plan = lastPlan as ImportPlanResult | null;
    const reason: "VALIDATION" | "STALE" | "FAILED" =
      error instanceof ImportValidationFailed ? "VALIDATION" : error instanceof StaleImportError ? "STALE" : "FAILED";
    const message =
      reason === "VALIDATION"
        ? `Import refused: ${plan?.summary.errorCount ?? 0} error(s) found during final validation.`
        : (error as Error).message;
    const issues = plan?.issues ?? [];
    let batchId: string | null = null;
    if (reason !== "STALE") batchId = await recordFailedBatch(db, user, request, sourceType, bytes, fileHash, message, plan, metadata()).catch(() => null);
    return { ok: false, batchId, reason, message, issues };
  }
}

class ImportValidationFailed extends Error {
  constructor(readonly result: ImportPlanResult) {
    super("validation failed");
  }
}

/** Records a failed / rolled back import (in its own transaction, after the rollback). */
async function recordFailedBatch(
  db: Database,
  user: AppUser,
  request: ImportRequest,
  sourceType: ScheduleFileKind,
  bytes: Uint8Array,
  fileHash: string,
  message: string,
  plan: ImportPlanResult | null,
  metadata: Record<string, unknown>,
): Promise<string | null> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into public.import_batches
         (project_id, source_type, target, import_mode, file_name, file_hash, file_size_bytes, data_date, status,
          total_rows, valid_rows, error_count, warning_count, error_message, validation_report, metadata, completed_at)
       values ($1, $16, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, now())
       returning id`,
      [
        request.projectId,
        importTargetOf(request.mode),
        request.mode,
        request.fileName,
        fileHash,
        bytes.byteLength,
        request.dataDate,
        plan?.summary.errorCount ? "FAILED" : "ROLLED_BACK",
        plan?.summary.totalRows ?? 0,
        plan ? plan.summary.totalRows - plan.summary.invalidRecords : 0,
        plan?.summary.errorCount ?? 0,
        plan?.summary.warningCount ?? 0,
        message,
        plan ? JSON.stringify({ summary: plan.summary, issues: plan.issues.slice(0, MAX_REPORTED_ISSUES) }) : null,
        JSON.stringify(metadata),
        sourceType,
      ],
    );
    return r.rows[0]?.id ?? null;
  });
}

// ---------------------------------------------------------------------------
// Projects and history
// ---------------------------------------------------------------------------
export interface ProjectOption {
  id: string;
  code: string;
  name: string;
  currentDataDate: IsoDate | null;
  activityCount: number;
  canEdit: boolean;
}

export async function listProjects(db: Database, user: AppUser): Promise<ProjectOption[]> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ id: string; code: string; name: string; current_data_date: string | null; activity_count: number; can_edit: boolean }>(
      `select p.id, p.code, p.name, p.current_data_date::text,
              (select count(*)::int from public.activities a where a.project_id = p.id) as activity_count,
              app.can_edit_schedule(p.id) as can_edit
       from public.projects p order by p.code`,
    );
    return r.rows.map((p) => ({ id: p.id, code: p.code, name: p.name, currentDataDate: p.current_data_date, activityCount: p.activity_count, canEdit: p.can_edit }));
  });
}

export interface NewProjectInput {
  code: string;
  name: string;
  startDate: IsoDate;
  plannedFinishDate: IsoDate;
  client?: string | null;
}

export async function createProject(db: Database, user: AppUser, input: NewProjectInput): Promise<ProjectOption> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into public.projects (code, name, client, start_date, planned_finish_date, status)
       values ($1, $2, $3, $4, $5, 'ACTIVE') returning id`,
      [input.code, input.name, input.client ?? null, input.startDate, input.plannedFinishDate],
    );
    const id = r.rows[0]!.id;
    await tx.query("insert into public.project_settings (project_id) values ($1)", [id]);
    return { id, code: input.code, name: input.name, currentDataDate: null, activityCount: 0, canEdit: true };
  });
}

export interface ImportBatchSummary {
  id: string;
  fileName: string | null;
  mode: ImportMode | null;
  target: string;
  dataDate: IsoDate | null;
  status: string;
  importedBy: string | null;
  importedAt: string;
  totalRows: number;
  errorCount: number;
  warningCount: number;
  errorMessage: string | null;
  summary: Record<string, number> | null;
}

export async function listImportBatches(db: Database, user: AppUser, projectId: string): Promise<ImportBatchSummary[]> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<Record<string, unknown>>(
      `select b.id, b.file_name, b.import_mode::text, b.target::text, b.data_date::text, b.status::text, b.metadata->>'importedByName' as imported_by,
              coalesce(b.completed_at, b.started_at) as imported_at, b.total_rows, b.error_count, b.warning_count, b.error_message,
              b.metadata->'summary' as summary
       from public.import_batches b where b.project_id = $1 order by b.started_at desc limit 200`,
      [projectId],
    );
    return r.rows.map((b) => ({
      id: String(b.id),
      fileName: (b.file_name as string | null) ?? null,
      mode: (b.import_mode as ImportMode | null) ?? null,
      target: String(b.target),
      dataDate: (b.data_date as string | null) ?? null,
      status: String(b.status),
      importedBy: (b.imported_by as string | null) ?? null,
      importedAt: new Date(b.imported_at as string).toISOString(),
      totalRows: Number(b.total_rows),
      errorCount: Number(b.error_count),
      warningCount: Number(b.warning_count),
      errorMessage: (b.error_message as string | null) ?? null,
      summary: (b.summary as Record<string, number> | null) ?? null,
    }));
  });
}

/** Issues stored on a batch (for the downloadable error report). */
export async function loadBatchIssues(db: Database, user: AppUser, batchId: string): Promise<{ fileName: string | null; issues: ImportIssue[] } | null> {
  return withUserTransaction(db, user, async (tx) => {
    const r = await tx.query<{ file_name: string | null; report: { issues?: ImportIssue[] } | null }>(
      "select file_name, validation_report as report from public.import_batches where id = $1",
      [batchId],
    );
    const row = r.rows[0];
    return row ? { fileName: row.file_name, issues: row.report?.issues ?? [] } : null;
  });
}
