/**
 * Test / tooling harness: an in-memory PostgreSQL (PGlite) with the Supabase stubs
 * and all migrations applied in filename order.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const SUPABASE_DIR = fileURLToPath(new URL("../../", import.meta.url));
export const MIGRATIONS_DIR = join(SUPABASE_DIR, "migrations");
export const SEED_FILE = join(SUPABASE_DIR, "seed.sql");

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export interface TestDbOptions {
  /** Also load supabase/seed.sql. */
  seed?: boolean;
}

export async function createTestDb(options: TestDbOptions = {}): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(SUPABASE_DIR, "local/supabase-stubs.sql"), "utf8"));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
  await db.exec(readFileSync(join(SUPABASE_DIR, "local/local-auth.sql"), "utf8"));
  if (options.seed) {
    await db.exec(readFileSync(SEED_FILE, "utf8"));
  }
  return db;
}

/** Runs `fn` as the given Supabase user (role authenticated, auth.uid() = userId), then resets. */
export async function asUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
