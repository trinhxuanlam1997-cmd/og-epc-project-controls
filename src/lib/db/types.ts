/**
 * Minimal database interface used by the services. Satisfied by PGlite (local development / tests)
 * and implementable for a Supabase PostgreSQL connection without changing the services.
 */
export interface QueryResult<T> {
  rows: T[];
  affectedRows?: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<unknown>;
}

export interface Database extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

/** The signed-in user on whose behalf a request runs (RLS identity). */
export interface AppUser {
  id: string;
  name: string;
  email: string;
  roleLabel: string;
  /** Super Admin: every permission on every project (informational; the database decides). */
  isSuperAdmin?: boolean;
}
