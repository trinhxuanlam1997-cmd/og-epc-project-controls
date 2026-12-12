import type { SeedPlan } from "./build-seed";
import { insertStatements, type SqlValue } from "./sql-writer";

const HEADER = `-- =============================================================================
-- SEED DATA — GENERATED FILE, DO NOT EDIT BY HAND
-- Source : src/lib/seed/build-seed.ts (from the Phase 1 SAMPLE DATA generator)
-- Rebuild: npm run db:seed
--
-- All projects, companies and figures below are SAMPLE DATA (fictitious) for
-- development, demonstration and tests. They do not represent a real project.
-- project_members is not seeded (it requires real auth.users); add members
-- after signing up, e.g.:
--   insert into public.project_members (project_id, user_id, role)
--   select id, '<auth user uuid>', 'PROJECT_MANAGER' from public.projects;  -- or set user_profiles.is_super_admin
-- =============================================================================
`;

/** Renders the seed plan as one transactional SQL script. */
export function renderSeedSql(plan: SeedPlan): string {
  const parts: string[] = [HEADER, "begin;", ""];
  for (const step of plan.steps) {
    if (step.kind === "sql") {
      parts.push(`-- ${step.comment}`, step.sql, "");
      continue;
    }
    parts.push(`-- ${step.table}: ${step.rows.length} rows`);
    parts.push(...insertStatements(step.table, step.rows as unknown as Array<Record<string, SqlValue>>));
    parts.push("");
  }
  parts.push("commit;", "");
  return parts.join("\n");
}
