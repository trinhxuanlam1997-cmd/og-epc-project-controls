import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { previewImport } from "@/lib/services/import/import-service";
import { parseImportRequest } from "@/lib/services/import/request-validation";
import { requireAccess } from "../../_shared/access";
import { handleError, readJsonField, readUpload } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/** Validates the file and compares it with the project. Nothing is written. */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const { fileName, bytes } = await readUpload(form);
    // The file kind (Excel / P6) and recorded name come from the uploaded file itself.
    const importRequest = { ...parseImportRequest(readJsonField(form, "request")), fileName };
    const db = await getDatabase();
    const user = await getCurrentUser();
    await requireAccess(db, user, importRequest.projectId, "importSchedule", "import preview");
    const result = await previewImport(db, user, importRequest, bytes);
    // Raw rows are not needed by the browser.
    const { rows: _rows, ...plan } = result.plan;
    void _rows;
    return Response.json({ ...result, plan });
  } catch (error) {
    return handleError(error);
  }
}
