import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { EXPORT_REPORTS, type ExportReport } from "@/lib/exporters/schedule-export";
import { exportReport } from "@/lib/services/export/export-service";
import { isoDate, uuid } from "@/lib/services/import/request-validation";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError, xlsxResponse } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/** GET /api/export/{activities|relationships|progress|critical|milestones}?project=<id>&date=YYYY-MM-DD */
export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  try {
    const { report } = await params;
    if (!EXPORT_REPORTS.some((r) => r.report === report)) return jsonError(404, `Unknown report "${report}".`);
    const url = new URL(request.url);
    const projectId = uuid(url.searchParams.get("project"), "Project");
    const date = url.searchParams.get("date");
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, projectId, "exportData", `${report} export`);
    const file = await exportReport(db, user, projectId, report as ExportReport, date ? isoDate(date, "Data Date") : null);
    return xlsxResponse(file.fileName, file.bytes);
  } catch (error) {
    return handleError(error);
  }
}
