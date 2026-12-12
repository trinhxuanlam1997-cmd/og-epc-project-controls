/** Locates the SQL files of supabase/ (single source of the schema). Server-only. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function supabaseDir(): string {
  return join(process.cwd(), "supabase");
}

export function migrationFileNames(): string[] {
  return readdirSync(join(supabaseDir(), "migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export function readSupabaseFile(...parts: string[]): string {
  return readFileSync(join(supabaseDir(), ...parts), "utf8");
}
