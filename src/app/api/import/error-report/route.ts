import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { buildErrorReport } from "@/lib/exporters/error-report";
import { fileNamePart, workbookToBuffer } from "@/lib/exporters/excel-writer";
import type { ImportIssue } from "@/lib/importers/import-types";
import { loadBatchIssues } from "@/lib/services/import/import-service";
import { BadRequestError, uuid } from "@/lib/services/import/request-validation";
import { requireRecordAccess } from "../../_shared/access";
import { handleError, jsonError, xlsxResponse } from "../../_shared/http";

const str = (v: unknown, max = 2000) => (v === null || v === undefined ? null : String(v).slice(0, max));

function sanitizeIssues(input: unknown): ImportIssue[] {
  if (!Array.isArray(input) || input.length > 20_000) throw new BadRequestError("Invalid issue list.");
  return input.map((raw) => {
    const i = (raw ?? {}) as Record<string, unknown>;
    return {
      severity: i.severity === "ERROR" ? "ERROR" : "WARNING",
      code: str(i.code, 60) ?? "",
      sheet: str(i.sheet, 100) ?? "",
      row: typeof i.row === "number" && Number.isInteger(i.row) ? i.row : null,
      column: str(i.column, 4),
      field: str(i.field, 100),
      value: str(i.value, 500),
      recordKey: str(i.recordKey, 200),
      message: str(i.message) ?? "",
    };
  });
}

/** Error report of a preview (issues posted by the browser). */
export async function POST(request: Request) {
  try {
    await getCurrentUser();
    const body = (await request.json()) as Record<string, unknown>;
    const fileName = str(body.fileName, 255) ?? "import.xlsx";
    const wb = buildErrorReport({ fileName, projectCode: str(body.projectCode, 50), generatedAt: new Date(), issues: sanitizeIssues(body.issues) });
    return xlsxResponse(`Import_Validation_${fileNamePart(fileName.replace(/\.xlsx$/i, ""))}.xlsx`, await workbookToBuffer(wb));
  } catch (error) {
    return handleError(error);
  }
}

/** Error report stored on an import batch. */
export async function GET(request: Request) {
  try {
    const batchId = uuid(new URL(request.url).searchParams.get("batch"), "Import batch");
    const db = await getDatabase();
    const user = await getCurrentUser();
    const denied = await requireRecordAccess(db, user, "import_batches", batchId, "exportData", "import error report");
    if (denied) return denied;
    const stored = await loadBatchIssues(db, user, batchId);
    if (!stored) return jsonError(404, "Import batch not found.");
    const fileName = stored.fileName ?? "import.xlsx";
    const wb = buildErrorReport({ fileName, generatedAt: new Date(), issues: stored.issues });
    return xlsxResponse(`Import_Report_${batchId.slice(0, 8)}.xlsx`, await workbookToBuffer(wb));
  } catch (error) {
    return handleError(error);
  }
}
