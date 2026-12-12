import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { parseWeightingSettings } from "@/lib/services/progress/request-validation";
import { createDraftConfig, listWeightingConfigs } from "@/lib/services/progress/weighting-service";
import { requireAccess } from "../_shared/access";
import { handleError } from "../_shared/http";

export async function GET(request: Request) {
  try {
    const projectId = uuid(new URL(request.url).searchParams.get("project"), "Project");
    return Response.json(await listWeightingConfigs(await getDatabase(), await getCurrentUser(), projectId));
  } catch (error) {
    return handleError(error);
  }
}

/** Creates a DRAFT configuration (optionally copying the weights of another version). */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const copyFrom = body.copyFrom ? uuid(body.copyFrom, "Source configuration") : null;
    const db = await getDatabase();
    const user = await getCurrentUser();
    const projectId = uuid(body.projectId, "Project");
    await requireAccess(db, user, projectId, "editActivities", "weighting configuration");
    const detail = await createDraftConfig(db, user, projectId, parseWeightingSettings(body.settings), copyFrom);
    return Response.json(detail, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
