import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { approveConfig } from "@/lib/services/progress/weighting-service";
import { requireRecordAccess } from "../../../_shared/access";
import { handleError } from "../../../_shared/http";

/** Approves a valid DRAFT (Project Admin / Planning Manager). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const db = await getDatabase();
    const user = await getCurrentUser();
    const id = uuid((await params).id, "Configuration");
    const denied = await requireRecordAccess(db, user, "progress_weighting_configs", id, "editBaseline", "approve weighting");
    if (denied) return denied;
    return Response.json(await approveConfig(db, user, id));
  } catch (error) {
    return handleError(error);
  }
}
