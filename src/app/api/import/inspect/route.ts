import { getCurrentUser } from "@/lib/auth/current-user";
import { inspectFile } from "@/lib/services/import/import-service";
import { handleError, readUpload } from "../../_shared/http";

/** Large schedules (10,000+ activities): allow long server work on serverless hosts (Vercel). */
export const maxDuration = 300;

/** Reads the workbook: sheets, headers, row counts, detected sheet types and automatic mapping. */
export async function POST(request: Request) {
  try {
    await getCurrentUser(); // signed-in users only; nothing is read from or written to the database
    const { fileName, bytes } = await readUpload(await request.formData());
    return Response.json(await inspectFile(fileName, bytes));
  } catch (error) {
    return handleError(error);
  }
}
