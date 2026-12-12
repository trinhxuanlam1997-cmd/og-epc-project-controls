import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { uuid } from "@/lib/services/import/request-validation";
import { removeLogicException } from "@/lib/services/schedule/schedule-analysis-service";
import { requireRecordAccess } from "../../../_shared/access";
import { handleError } from "../../../_shared/http";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const db = await getDatabase();
    const user = await getCurrentUser();
    const id = uuid((await params).id, "Exception");
    const denied = await requireRecordAccess(db, user, "logic_exceptions", id, "editBaseline", "remove logic exception");
    if (denied) return denied;
    await removeLogicException(db, user, id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleError(error);
  }
}
