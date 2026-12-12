import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { parseWeights, parseWeightingSettings } from "@/lib/services/progress/request-validation";
import { deleteDraftConfig, getConfigDetail, updateDraftConfig } from "@/lib/services/progress/weighting-service";
import { requireRecordAccess } from "../../_shared/access";
import { handleError } from "../../_shared/http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  try {
    return Response.json(await getConfigDetail(await getDatabase(), await getCurrentUser(), uuid((await params).id, "Configuration")));
  } catch (error) {
    return handleError(error);
  }
}

/** Updates settings and/or weights of a DRAFT; returns the validation against the current schedule. */
export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const changes = {
      settings: body.settings === undefined ? undefined : parseWeightingSettings(body.settings),
      weights: body.weights === undefined ? undefined : parseWeights(body.weights),
    };
    const db = await getDatabase();
    const user = await getCurrentUser();
    const id = uuid((await params).id, "Configuration");
    const denied = await requireRecordAccess(db, user, "progress_weighting_configs", id, "editActivities", "edit weighting");
    if (denied) return denied;
    return Response.json(await updateDraftConfig(db, user, id, changes));
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const db = await getDatabase();
    const user = await getCurrentUser();
    const id = uuid((await params).id, "Configuration");
    const denied = await requireRecordAccess(db, user, "progress_weighting_configs", id, "editActivities", "delete weighting");
    if (denied) return denied;
    await deleteDraftConfig(db, user, id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleError(error);
  }
}
