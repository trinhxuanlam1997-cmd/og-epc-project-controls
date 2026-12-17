/** Helpers for API route handlers: uniform JSON errors, file upload, xlsx download. */
import { gunzipSync } from "node:zlib";
import { WorkbookReadError, MAX_FILE_BYTES } from "@/lib/importers/excel-reader";
import { ProjectNotFoundError } from "@/lib/services/import/schedule-state-repository";
import { BadRequestError } from "@/lib/services/import/request-validation";
import { ProgressCalculationError } from "@/lib/services/progress/progress-service";
import { WeightingError } from "@/lib/services/progress/weighting-service";
import { ScheduleSettingsError } from "@/lib/services/schedule/schedule-analysis-service";
import { AuthError } from "@/lib/auth/local-auth";
import { PermissionDeniedError } from "@/lib/services/security/access-service";
import { ConstructionWriteError } from "@/lib/services/construction/construction-mutations";
import { ReportRequestError } from "@/lib/services/reporting/report-builder";
import { ReportPermissionError, ReportWriteError } from "@/lib/services/reporting/report-service";

export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Maps known errors to HTTP responses; unknown errors are logged and hidden. */
export function handleError(error: unknown): Response {
  // getCurrentUser() redirects to /login when the session is missing or expired: an API answers 401.
  if (typeof (error as { digest?: unknown })?.digest === "string" && (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")) {
    return jsonError(401, "Your session has expired. Sign in again.");
  }
  if (error instanceof PermissionDeniedError) return jsonError(403, error.message);
  // request.json() on a malformed body.
  if (error instanceof SyntaxError) return jsonError(400, "The request body is not valid JSON.");
  if (error instanceof AuthError) return jsonError(error.code === "EMAIL_TAKEN" ? 409 : error.code === "LOCKED" ? 429 : 400, error.message);
  if (error instanceof BadRequestError || error instanceof WorkbookReadError) return jsonError(400, error.message);
  if (error instanceof ProjectNotFoundError) return jsonError(404, error.message);
  if (error instanceof WeightingError || error instanceof ProgressCalculationError) return jsonError(409, error.message);
  if (error instanceof ScheduleSettingsError) return jsonError(403, error.message);
  if (error instanceof ReportPermissionError) return jsonError(403, error.message);
  if (error instanceof ConstructionWriteError || error instanceof ReportWriteError) return jsonError(409, error.message);
  if (error instanceof ReportRequestError) return jsonError(400, error.message);
  const e = error as { code?: string; message?: string };
  if (/WEIGHTING_LOCKED/.test(e?.message ?? "")) return jsonError(409, "An approved weighting configuration cannot be changed. Create a new version.");
  const workflow = /(REPORT_WORKFLOW|REPORT_IMMUTABLE|SITE_RECORD_LOCKED|MEMBERSHIP_INVALID): (.*)/.exec(e?.message ?? "");
  if (workflow) return jsonError(409, workflow[2]!.charAt(0).toUpperCase() + workflow[2]!.slice(1) + ".");
  if (e?.code === "42501" || /row-level security|PERMISSION_DENIED/i.test(e?.message ?? "")) {
    const denied = /PERMISSION_DENIED: (.*)/.exec(e?.message ?? "");
    if (denied) return jsonError(403, denied[1]!.charAt(0).toUpperCase() + denied[1]!.slice(1) + ".");
    return jsonError(403, "You do not have permission for this action on the selected project.");
  }
  console.error(error);
  return jsonError(500, "Unexpected server error. No data was changed.");
}

/** Largest Primavera P6 file (.xer / .xml) after decompression. */
export const MAX_P6_BYTES = 150 * 1024 * 1024;

/**
 * Reads the uploaded schedule file: Excel (.xlsx) or Primavera P6 (.xer / .xml). P6 files may be
 * sent gzip-compressed by the browser (text compresses ~10×, which keeps large schedules under the
 * hosting request limit); they are decompressed here with a hard output limit (no gzip bomb). The
 * file hash is computed on the original (decompressed) bytes.
 */
export async function readUpload(form: FormData): Promise<{ fileName: string; bytes: Uint8Array }> {
  const file = form.get("file");
  if (!(file instanceof File)) throw new BadRequestError("Upload an Excel workbook (.xlsx) or a Primavera P6 export (.xer / .xml).");
  if (file.size > MAX_FILE_BYTES) throw new BadRequestError(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  // Keep the base name only (no client path), bounded length, no control characters.
  const fileName = (file.name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!/\.(xlsx|xer|xml)$/i.test(fileName)) throw new BadRequestError("Only Excel (.xlsx) and Primavera P6 (.xer, .xml) files are supported.");
  if (fileName.length > 255) throw new BadRequestError("The file name is longer than 255 characters.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const gzip = bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!gzip) return { fileName, bytes };
  if (/\.xlsx$/i.test(fileName)) throw new BadRequestError("The file is not an Excel .xlsx workbook.");
  try {
    const out = gunzipSync(bytes, { maxOutputLength: MAX_P6_BYTES });
    return { fileName, bytes: new Uint8Array(out.buffer, out.byteOffset, out.byteLength) };
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) {
      throw new BadRequestError(`The P6 file is larger than ${MAX_P6_BYTES / 1024 / 1024} MB.`);
    }
    throw new BadRequestError("The compressed upload could not be read. Upload the file again.");
  }
}

export function readJsonField(form: FormData, name: string): unknown {
  const raw = form.get(name);
  if (typeof raw !== "string") throw new BadRequestError(`Missing ${name}.`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new BadRequestError(`${name} is not valid JSON.`);
  }
}

export function xlsxResponse(fileName: string, bytes: Uint8Array): Response {
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
