import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { commitImport } from "@/lib/services/import/import-service";
import { BadRequestError, parseImportRequest } from "@/lib/services/import/request-validation";
import { requireAccess } from "../../_shared/access";
import { handleError, readJsonField, readUpload } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/** Re-validates and imports in one transaction (rollback on any error). */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const { fileName, bytes } = await readUpload(form);
    // The file kind (Excel / P6) and recorded name come from the uploaded file itself.
    const importRequest = { ...parseImportRequest(readJsonField(form, "request")), fileName };
    const stateToken = form.get("stateToken");
    if (typeof stateToken !== "string" || !stateToken) throw new BadRequestError("Validate the file before importing.");
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, importRequest.projectId, "importSchedule", "import commit");
    const result = await commitImport(db, user, importRequest, bytes, stateToken);
    return Response.json(result, { status: result.ok ? 200 : result.reason === "STALE" ? 409 : 422 });
  } catch (error) {
    return handleError(error);
  }
}
