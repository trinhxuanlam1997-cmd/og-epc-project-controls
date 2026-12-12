/** Permission checks for API routes (before any write / export). */
import type { AppUser, Database } from "@/lib/db";
import { withUserTransaction } from "@/lib/db";
import { requireAccess, type AccessCheck } from "@/lib/services/security/access-service";
import { jsonError } from "./http";

export { requireAccess, requireSuperAdmin } from "@/lib/services/security/access-service";

/** Project of a record visible to the user (RLS), or null. Table names are fixed by the callers. */
export async function projectOfRecord(db: Database, user: AppUser, table: "progress_weighting_configs" | "logic_exceptions" | "import_batches", id: string): Promise<string | null> {
  return withUserTransaction(db, user, async (tx) => (await tx.query<{ project_id: string }>(`select project_id from public.${table} where id = $1`, [id])).rows[0]?.project_id ?? null);
}

/** requireAccess for a record addressed by id: 404 when the record is not visible to the user. */
export async function requireRecordAccess(db: Database, user: AppUser, table: Parameters<typeof projectOfRecord>[2], id: string, check: AccessCheck, action: string): Promise<Response | null> {
  const projectId = await projectOfRecord(db, user, table, id);
  if (!projectId) return jsonError(404, "Record not found.");
  await requireAccess(db, user, projectId, check, action);
  return null;
}
