import { getCurrentUser } from "@/lib/auth/current-user";
import { inspectFile } from "@/lib/services/import/import-service";
import { handleError, readUpload } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/**
 * Reads the file (Excel workbook or P6 XER / XML): sheets, headers, row counts, detected sheet types
 * and automatic mapping; for P6 also the projects in the file, calendars and conversion notes.
 */
export async function POST(request: Request) {
  try {
    await getCurrentUser(); // signed-in users only; nothing is read from or written to the database
    const form = await request.formData();
    const { fileName, bytes } = await readUpload(form);
    const p6Project = form.get("p6Project");
    return Response.json(await inspectFile(fileName, bytes, typeof p6Project === "string" && p6Project ? p6Project.slice(0, 100) : null));
  } catch (error) {
    return handleError(error);
  }
}
