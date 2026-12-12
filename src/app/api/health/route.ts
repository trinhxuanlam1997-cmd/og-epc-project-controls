import { authProviderKind } from "@/lib/auth/config";
import { databaseKind, getDatabase } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/health – deployment check (public, no data): database reachable, schema version,
 * which providers are configured. Never returns secrets or counts of business data.
 */
export async function GET() {
  const started = Date.now();
  try {
    const db = await getDatabase();
    const r = await db.query<{ ok: boolean; profiles: boolean }>("select true as ok, to_regclass('public.user_profiles') is not null as profiles");
    return Response.json({
      status: r.rows[0]?.ok && r.rows[0].profiles ? "ok" : "schema_missing",
      database: databaseKind(),
      auth: authProviderKind(),
      latencyMs: Date.now() - started,
    });
  } catch {
    return Response.json({ status: "database_unreachable", database: databaseKind(), auth: authProviderKind() }, { status: 503 });
  }
}
