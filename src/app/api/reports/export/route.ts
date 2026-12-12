import { readFile } from "node:fs/promises";
import path from "node:path";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { fileNamePart, workbookToBuffer } from "@/lib/exporters/excel-writer";
import { buildReportWorkbook } from "@/lib/exporters/report-export";
import { getSelection } from "@/lib/services/context-service";
import { loadReportForView } from "@/lib/services/reporting/report-loader";
import { parseReportParams } from "@/lib/services/reporting/report-params";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError, xlsxResponse } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

async function companyLogo(): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path.join(process.cwd(), "public", "brand", "company-logo.png")));
  } catch {
    return null;
  }
}

/** GET /api/reports/export?project=<code>&date=&kind=&periodEnd=&discipline=&area=&contractor= | &revision=<id> */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const selection = await getSelection(Object.fromEntries(url.searchParams.entries()));
    if (!selection?.project.dbId) return jsonError(404, "Project not found.");
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, selection.project.dbId, "exportData", "report export");
    const loaded = await loadReportForView(db, user, selection.project.dbId, selection.reportingDate, parseReportParams(url.searchParams));
    if (!loaded) return jsonError(404, "Report revision not found.");
    const wb = buildReportWorkbook(loaded.model, loaded.issue, await companyLogo());
    const rev = loaded.revision ? `_Rev${loaded.revision.revision}` : "_PREVIEW";
    return xlsxResponse(`${fileNamePart(loaded.model.documentNumber)}${rev}.xlsx`, await workbookToBuffer(wb));
  } catch (error) {
    return handleError(error);
  }
}
