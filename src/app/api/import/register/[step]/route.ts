import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { BadRequestError, parseRegisterImportRequest } from "@/lib/services/import/request-validation";
import { commitRegisterImport, inspectRegisterFile, previewRegisterImport, registerAccessNeeded } from "@/lib/services/import/register-import-service";
import { requireAccess } from "../../../_shared/access";
import { handleError, jsonError, readJsonField, readUpload } from "../../../_shared/http";

export const maxDuration = 300;

type Ctx = { params: Promise<{ step: string }> };

/**
 * POST /api/import/register/{inspect|preview|commit}: "Site & register data" Excel import.
 * inspect reads the file only; preview validates (nothing written); commit re-validates and writes
 * in one transaction. Writing needs Import Schedule (import batch) plus the permission of each
 * selected sheet (as for manual entry).
 */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { step } = await params;
    if (step !== "inspect" && step !== "preview" && step !== "commit") return jsonError(404, "Unknown import step.");
    const user = await getCurrentUser();
    const form = await request.formData();
    const { fileName, bytes } = await readUpload(form);
    if (!/\.xlsx$/i.test(fileName)) throw new BadRequestError("Site & register data are imported from an Excel workbook (.xlsx).");
    if (step === "inspect") return Response.json(await inspectRegisterFile(fileName, bytes));

    const importRequest = { ...parseRegisterImportRequest(readJsonField(form, "request")), fileName };
    const db = await getDatabase();
    await requireAccess(db, user, importRequest.projectId, "importSchedule", `register import ${step}`);
    for (const check of registerAccessNeeded(importRequest.selections)) await requireAccess(db, user, importRequest.projectId, check, `register import ${step}`);
    if (step === "preview") return Response.json(await previewRegisterImport(db, user, importRequest, bytes));

    const stateToken = form.get("stateToken");
    if (typeof stateToken !== "string" || !stateToken) throw new BadRequestError("Validate the file before importing.");
    const result = await commitRegisterImport(db, user, importRequest, bytes, stateToken);
    return Response.json(result, { status: result.ok ? 200 : result.reason === "STALE" ? 409 : 422 });
  } catch (error) {
    return handleError(error);
  }
}
