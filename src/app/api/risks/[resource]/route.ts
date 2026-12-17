import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { deleteRiskAction, saveRisk, saveRiskAction } from "@/lib/services/risks/risk-mutations";
import { requireAccess } from "../../_shared/access";
import { handleError, jsonError } from "../../_shared/http";

type Ctx = { params: Promise<{ resource: string }> };

/** POST /api/risks/{risks|actions}: create / update a risk (with its review) or a mitigation action. */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { resource } = await params;
    if (resource !== "risks" && resource !== "actions") return jsonError(404, "Unknown resource.");
    const body = (await request.json()) as Record<string, unknown>;
    const projectId = uuid(body.projectId, "Project");
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, projectId, "manageControls", `risk register ${resource}`);
    const id = resource === "risks" ? await saveRisk(db, user, projectId, body) : await saveRiskAction(db, user, projectId, body);
    return Response.json({ id });
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/risks/actions?project=&id= (open actions only; risks are closed, never deleted). */
export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const { resource } = await params;
    if (resource !== "actions") return jsonError(404, `Cannot delete "${resource}".`);
    const url = new URL(request.url);
    const projectId = uuid(url.searchParams.get("project"), "Project");
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, projectId, "manageControls", "delete risk action");
    await deleteRiskAction(db, user, projectId, String(url.searchParams.get("id") ?? ""));
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleError(error);
  }
}
