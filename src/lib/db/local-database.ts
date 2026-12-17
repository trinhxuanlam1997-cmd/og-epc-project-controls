/**
 * Local development database: PGlite (PostgreSQL in WASM) persisted in .data/pglite, built from the
 * same supabase/migrations as production plus the local Supabase stand-ins (auth schema, roles).
 * Used while no Supabase project is connected. Server-only.
 *
 * - First start: stubs + all migrations + SAMPLE DATA seed.
 * - Every start: local auth stand-in (supabase/local/local-auth.sql) + SAMPLE accounts (one per role).
 * - Later starts: only migrations not applied yet (tracked in local_meta.schema_migrations).
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ensureLocalAccounts } from "@/lib/auth/local-accounts";
import { migrationFileNames, readSupabaseFile } from "./migrations";
import type { Database } from "./types";

const globalForDb = globalThis as unknown as { __localDb?: Promise<PGlite> };

export function localDataDir(): string {
  return process.env.LOCAL_DB_DIR ?? join(process.cwd(), ".data", "pglite");
}

async function migrate(db: PGlite): Promise<void> {
  const fresh = (await db.query<{ exists: boolean }>("select to_regclass('local_meta.schema_migrations') is not null as exists")).rows[0]?.exists !== true;
  if (fresh) {
    await db.exec(readSupabaseFile("local", "supabase-stubs.sql"));
    await db.exec("create schema local_meta; create table local_meta.schema_migrations (name text primary key, applied_at timestamptz not null default now());");
  }
  const applied = new Set((await db.query<{ name: string }>("select name from local_meta.schema_migrations")).rows.map((r) => r.name));
  const newlyApplied: string[] = [];
  for (const file of migrationFileNames()) {
    if (applied.has(file)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(readSupabaseFile("migrations", file));
      await tx.query("insert into local_meta.schema_migrations (name) values ($1)", [file]);
    });
    newlyApplied.push(file);
  }
  if (!fresh) await syncLateSeedTables(db, newlyApplied);
  // Local stand-in for Supabase Auth (idempotent) and the SAMPLE accounts.
  await db.exec(readSupabaseFile("local", "local-auth.sql"));
  if (fresh) await db.exec(readSupabaseFile("seed.sql"));
  await ensureLocalAccounts(db, localDataDir());
}

/**
 * SAMPLE DATA added or changed after a local database was created (the full seed only runs on a
 * fresh database). Applied once, when the related migration runs on that local database.
 */
interface LateSeedTable {
  migration: string;
  table: string;
  /** Columns refreshed from the seed for rows that already exist (default: keep existing rows). */
  updateColumns?: readonly string[];
  /** SQL run first (e.g. removing superseded SAMPLE rows). */
  before?: string;
  /** Skip the table when this query returns a row (e.g. history already written by the migration). */
  skipIf?: string;
}

const SEED_BATCHES = "(select id from public.import_batches where source_type = 'SEED')";

const LATE_SEED_TABLES: readonly LateSeedTable[] = [
  { migration: "20261213000100_progress_engine.sql", table: "progress_weighting_configs" },
  { migration: "20261214000100_dashboard_dimensions.sql", table: "areas", updateColumns: ["parent_id", "area_type"] },
  { migration: "20261214000100_dashboard_dimensions.sql", table: "activities", updateColumns: ["system_id"] },
  {
    migration: "20261214000100_dashboard_dimensions.sql",
    table: "manpower_updates",
    // SAMPLE manpower was per discipline only; it is replaced by discipline × area rows.
    before: `delete from public.manpower_updates where area_id is null and import_batch_id in ${SEED_BATCHES}`,
  },
  { migration: "20261216000100_construction_management.sql", table: "disciplines" },
  { migration: "20261216000100_construction_management.sql", table: "constraints", updateColumns: ["target_clearance_date"] },
  { migration: "20261216000100_construction_management.sql", table: "manpower_updates", updateColumns: ["overtime_hours", "required_headcount"] },
  { migration: "20261216000100_construction_management.sql", table: "construction_quantities" },
  { migration: "20261216000100_construction_management.sql", table: "quantity_progress" },
  { migration: "20261216000100_construction_management.sql", table: "workfront_checks" },
  { migration: "20261216000100_construction_management.sql", table: "constraint_activities" },
  { migration: "20261216000100_construction_management.sql", table: "recovery_actions" },
  { migration: "20261217000100_project_reporting.sql", table: "equipment_daily" },
  { migration: "20261217000100_project_reporting.sql", table: "daily_site_records" },
  { migration: "20261222000100_materials_and_risks.sql", table: "material_items" },
  { migration: "20261222000100_materials_and_risks.sql", table: "material_transactions" },
  // The migration records one review per existing risk; the SAMPLE history is only added when it did not.
  { migration: "20261222000100_materials_and_risks.sql", table: "risk_reviews", skipIf: "select 1 from public.risk_reviews limit 1" },
  { migration: "20261222000100_materials_and_risks.sql", table: "risk_actions" },
];

async function syncLateSeedTables(db: PGlite, newlyApplied: readonly string[]): Promise<void> {
  const seed = readSupabaseFile("seed.sql");
  for (const entry of LATE_SEED_TABLES) {
    if (!newlyApplied.includes(entry.migration)) continue;
    if (entry.skipIf && (await db.query(entry.skipIf)).rows.length > 0) continue;
    const statements = seed.match(new RegExp(`insert into public\\.${entry.table} \\([^;]*?;`, "g")) ?? [];
    const conflict = entry.updateColumns?.length
      ? `on conflict (id) do update set ${entry.updateColumns.map((c) => `${c} = excluded.${c}`).join(", ")}`
      : "on conflict do nothing";
    try {
      await db.transaction(async (tx) => {
        if (entry.before) await tx.exec(entry.before);
        for (const statement of statements) await tx.exec(`${statement.replace(/;$/, "")} ${conflict};`);
      });
    } catch (error) {
      console.warn(`Local seed sync of ${entry.table} skipped: ${(error as Error).message}`);
    }
  }
}

async function open(): Promise<PGlite> {
  const dir = localDataDir();
  mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir);
  await db.waitReady;
  await migrate(db);
  return db;
}

export function getLocalDatabase(): Promise<Database> {
  globalForDb.__localDb ??= open().catch((error) => {
    globalForDb.__localDb = undefined;
    throw error;
  });
  return globalForDb.__localDb as Promise<Database>;
}
