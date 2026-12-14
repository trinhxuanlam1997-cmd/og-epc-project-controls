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
  } catch (error) {
    const reason = classifyDatabaseError(error);
    // Full message goes to the server log only (Vercel → Logs); the response carries a coarse category.
    console.error(`[health] database unreachable (${reason}):`, error instanceof Error ? error.message : error);
    return Response.json({ status: "database_unreachable", reason, database: databaseKind(), auth: authProviderKind() }, { status: 503 });
  }
}

/** Coarse, secret-free category of a connection failure (for operators reading /api/health). */
function classifyDatabaseError(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  const code = e?.code ?? "";
  const message = (e?.message ?? "").toLowerCase();
  if (code === "28P01" || message.includes("password authentication failed")) return "AUTH_FAILED";
  if (message.includes("tenant or user not found")) return "TENANT_OR_USER_NOT_FOUND";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "HOST_NOT_FOUND";
  if (code === "ECONNREFUSED") return "CONNECTION_REFUSED";
  if (code === "ETIMEDOUT" || message.includes("timeout")) return "TIMEOUT";
  if (message.includes("certificate") || message.includes("ssl") || message.includes("tls")) return "TLS";
  if (message.includes("invalid url") || message.includes("url")) return "INVALID_URL";
  if (message.includes("refused") && message.includes("production")) return "LOCAL_DB_REFUSED";
  return "OTHER";
}
