import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { BadRequestError, uuid } from "@/lib/services/import/request-validation";
import { decideReport, deleteEquipment, generateReportRevision, saveEquipment, saveSiteRecord, setReportLogo, setSiteRecordStatus } from "@/lib/services/reporting/report-service";
import { parseDecision, parseEquipment, parseLogo, parseReportRequest, parseSiteRecord } from "@/lib/services/reporting/request-validation";
import { isIsoDate } from "@/lib/domain/dates";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError } from "../../_shared/http";

type Ctx = { params: Promise<{ action: string }> };

/** POST /api/reports/{generate|decide|site-record|site-status|equipment|logo} – body carries projectId. */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    const body = (await request.json()) as Record<string, unknown>;
    const projectId = uuid(body.projectId, "Project");
    const db = await getDatabase();
    const user = await getCurrentUser();
    switch (action) {
      case "generate": {
        await requireAccess(db, user, projectId, "manageControls", "generate report");
        const req = parseReportRequest(body);
        const comments = typeof body.comments === "string" ? body.comments : null;
        return Response.json(await generateReportRevision(db, user, req, comments));
      }
      case "decide": {
        await requireAccess(db, user, projectId, "approveReports", "review / approve report");
        const status = await decideReport(db, user, projectId, uuid(body.id, "Report revision"), parseDecision(body.decision), typeof body.comment === "string" ? body.comment : null);
        return Response.json({ status });
      }
      case "site-record":
        await requireAccess(db, user, projectId, "manageControls", "daily site record");
        await saveSiteRecord(db, user, projectId, parseSiteRecord(body));
        return Response.json({ ok: true });
      case "site-status": {
        const date = typeof body.reportDate === "string" && isIsoDate(body.reportDate) ? body.reportDate : null;
        if (!date) throw new BadRequestError("Date must be YYYY-MM-DD.");
        if (body.status !== "CONFIRMED" && body.status !== "DRAFT") throw new BadRequestError("Status must be CONFIRMED or DRAFT.");
        await requireAccess(db, user, projectId, body.status === "DRAFT" ? "editBaseline" : "manageControls", "daily site record status");
        await setSiteRecordStatus(db, user, projectId, date, body.status);
        return Response.json({ ok: true });
      }
      case "equipment":
        await requireAccess(db, user, projectId, "manageControls", "equipment");
        return Response.json({ id: await saveEquipment(db, user, projectId, parseEquipment(body)) });
      case "logo":
        await requireAccess(db, user, projectId, "editBaseline", "report logo");
        await setReportLogo(db, user, projectId, parseLogo(body.logo));
        return Response.json({ ok: true });
      default:
        return jsonError(404, "Unknown action.");
    }
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/reports/equipment?project=<id>&id=<line id> */
export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const { action } = await params;
    if (action !== "equipment") return jsonError(404, "Unknown action.");
    const url = new URL(request.url);
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(url.searchParams.get("project"), "Project");
    await requireAccess(db, user, projectId, "manageControls", "delete equipment");
    await deleteEquipment(db, user, projectId, uuid(url.searchParams.get("id"), "Equipment line"));
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleError(error);
  }
}
