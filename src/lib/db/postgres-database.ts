/**
 * Production database: PostgreSQL on Supabase through `pg`, used when DATABASE_URL is set.
 * Schema = supabase/migrations applied with the Supabase CLI (never the local stand-ins).
 * Type parsing mirrors PGlite so the services behave identically locally and online:
 * int/float → number, int8 → number when safe, numeric → string, json → object,
 * date / timestamp / timestamptz → Date (date = UTC midnight). Server-only.
 */
import "server-only";
import pg from "pg";
import type { Database, QueryResult, Queryable } from "./types";

const OID = { INT8: 20, INT2: 21, INT4: 23, OID: 26, FLOAT4: 700, FLOAT8: 701, DATE: 1082, TIMESTAMP: 1114, TIMESTAMPTZ: 1184, JSON: 114, JSONB: 3802 } as const;

const toDate = (v: string) => (v === "infinity" ? Infinity : v === "-infinity" ? -Infinity : new Date(v));
const PARSERS: Record<number, (v: string) => unknown> = {
  [OID.INT2]: Number,
  [OID.INT4]: Number,
  [OID.OID]: Number,
  [OID.FLOAT4]: Number,
  [OID.FLOAT8]: Number,
  [OID.INT8]: (v) => {
    const b = BigInt(v);
    return b < Number.MIN_SAFE_INTEGER || b > Number.MAX_SAFE_INTEGER ? b : Number(b);
  },
  [OID.DATE]: toDate,
  [OID.TIMESTAMP]: toDate,
  [OID.TIMESTAMPTZ]: toDate,
  [OID.JSON]: (v) => JSON.parse(v),
  [OID.JSONB]: (v) => JSON.parse(v),
};

/** Per-connection type parsers (the global pg.types registry is left untouched). */
export const pgTypes = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    const parser = format !== "binary" ? PARSERS[oid] : undefined;
    return parser ?? (pg.types.getTypeParser as (o: number, f?: string) => (v: string) => unknown)(oid, format);
  },
};

function wrap(client: { query: pg.Pool["query"] | pg.PoolClient["query"] }): Queryable {
  return {
    async query<T>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
      const r = await (client.query as (q: pg.QueryConfig) => Promise<pg.QueryResult>)({ text: sql, values: params as unknown[] | undefined, types: pgTypes as pg.CustomTypesConfig });
      const command = r.command?.toUpperCase();
      return { rows: r.rows as T[], affectedRows: command === "SELECT" ? undefined : (r.rowCount ?? 0) };
    },
    async exec(sql: string) {
      return client.query(sql);
    },
  };
}

export function createPostgresDatabase(connectionString: string, options: { max?: number } = {}): Database & { end(): Promise<void> } {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? Number(process.env.DATABASE_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Supabase requires TLS; the pooler certificate chain is not in Node's default store.
    ssl: /localhost|127\.0\.0\.1/.test(connectionString) || /sslmode=disable/.test(connectionString) ? undefined : { rejectUnauthorized: false },
  });
  const root = wrap(pool);
  return {
    ...root,
    async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn(wrap(client));
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
