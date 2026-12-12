/**
 * Server-side database access. The signed-in user comes from @/lib/auth/current-user.
 * DATABASE_URL set → PostgreSQL / Supabase (production). Otherwise → local PGlite
 * development database (refused in production unless ALLOW_LOCAL_DB=true).
 */
import type { Database } from "./types";

export type { AppUser, Database, Queryable } from "./types";
export { withUserTransaction } from "./session";

export type DatabaseKind = "postgres" | "local";
export const databaseKind = (): DatabaseKind => (process.env.DATABASE_URL ? "postgres" : "local");

const globalForDb = globalThis as unknown as { __pgDb?: Database };

export async function getDatabase(): Promise<Database> {
  if (databaseKind() === "postgres") {
    if (!globalForDb.__pgDb) {
      const { createPostgresDatabase } = await import("./postgres-database");
      globalForDb.__pgDb = createPostgresDatabase(process.env.DATABASE_URL!);
    }
    return globalForDb.__pgDb;
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_DB !== "true") {
    throw new Error("No database configured: set DATABASE_URL (Supabase PostgreSQL) for production, or ALLOW_LOCAL_DB=true for a local preview build.");
  }
  const { getLocalDatabase } = await import("./local-database");
  return getLocalDatabase();
}
