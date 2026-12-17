/**
 * Generates docs/database/erd.md (Mermaid ER diagram) and docs/database/data-dictionary.md
 * from the migrations: applies them to an in-memory PostgreSQL (PGlite) and reads the catalog,
 * so the documentation always matches the schema. Run: npm run db:docs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { INTEGRITY_RULES } from "@/lib/validation/integrity-rules";
import { createTestDb, migrationFiles } from "../supabase/tests/helpers/harness";

const OUT_DIR = new URL("../docs/database/", import.meta.url);

/** Domain groups (document order). */
const GROUPS: Array<{ title: string; tables: string[] }> = [
  { title: "Project management", tables: ["projects", "project_members", "project_settings", "project_calendars", "calendar_exceptions", "reporting_periods", "import_batches", "import_rows", "p6_raw_records"] },
  { title: "Progress calculation", tables: ["progress_weighting_configs", "progress_weights"] },
  { title: "Users and security", tables: ["user_profiles", "role_permissions", "security_events"] },
  { title: "Reporting", tables: ["daily_site_records", "equipment_daily", "project_reports"] },
  { title: "Construction management", tables: ["construction_quantities", "quantity_progress", "workfront_checks", "constraint_activities", "recovery_actions"] },
  { title: "Material readiness", tables: ["material_items", "material_transactions"] },
  { title: "Schedule analysis", tables: ["logic_exceptions", "schedule_snapshots", "schedule_snapshot_activities", "schedule_snapshot_relationships"] },
  { title: "WBS & master data", tables: ["wbs", "disciplines", "areas", "systems", "subcontractors"] },
  { title: "Schedule", tables: ["activities", "activity_relationships"] },
  { title: "Baselines", tables: ["schedule_baselines", "baseline_activities"] },
  { title: "Progress history", tables: ["progress_updates", "progress_snapshots"] },
  { title: "Manpower & registers", tables: ["manpower_updates", "constraints", "risks", "risk_reviews", "risk_actions", "milestones"] },
  { title: "Audit", tables: ["audit_log"] },
];

interface Column {
  table_name: string;
  column_name: string;
  data_type: string;
  not_null: boolean;
  default_value: string | null;
  generated: string | null;
  description: string | null;
}
interface Constraint {
  table_name: string;
  name: string;
  type: string;
  definition: string;
}
interface ForeignKey {
  table_name: string;
  ref_table: string;
  columns: string[];
  ref_columns: string[];
  definition: string;
}

const db = await createTestDb();

const tables = (
  await db.query<{ table_name: string; description: string | null; rls: boolean }>(`
    select c.relname as table_name, obj_description(c.oid, 'pg_class') as description, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by c.relname`)
).rows;

const columns = (
  await db.query<Column>(`
    select c.relname as table_name, a.attname as column_name,
           format_type(a.atttypid, a.atttypmod) as data_type,
           a.attnotnull as not_null,
           case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end as default_value,
           case when a.attgenerated <> '' then pg_get_expr(d.adbin, d.adrelid) end as generated,
           col_description(c.oid, a.attnum) as description
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
    order by c.relname, a.attnum`)
).rows;

const constraints = (
  await db.query<Constraint>(`
    select c.relname as table_name, k.conname as name, k.contype as type, pg_get_constraintdef(k.oid) as definition
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' order by c.relname, k.contype, k.conname`)
).rows;

const foreignKeys = (
  await db.query<ForeignKey>(`
    select c.relname as table_name, r.relname as ref_table,
           array(select a.attname from unnest(k.conkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i)::text[] as columns,
           array(select a.attname from unnest(k.confkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by u.i)::text[] as ref_columns,
           pg_get_constraintdef(k.oid) as definition
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_class r on r.oid = k.confrelid
    where n.nspname = 'public' and k.contype = 'f' order by c.relname, k.conname`)
).rows;

const indexes = (
  await db.query<{ table_name: string; name: string; definition: string }>(`
    select tablename as table_name, indexname as name, indexdef as definition
    from pg_indexes where schemaname = 'public' order by tablename, indexname`)
).rows;

const triggers = (
  await db.query<{ table_name: string; name: string; definition: string }>(`
    select c.relname as table_name, t.tgname as name, pg_get_triggerdef(t.oid) as definition
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal order by c.relname, t.tgname`)
).rows;

const policies = (
  await db.query<{ table_name: string; name: string; command: string; using_expr: string | null; check_expr: string | null }>(`
    select tablename as table_name, policyname as name, cmd as command, qual as using_expr, with_check as check_expr
    from pg_policies where schemaname = 'public' order by tablename, policyname`)
).rows;

const enums = (
  await db.query<{ name: string; labels: string[] }>(`
    select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder)::text[] as labels
    from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' group by t.typname order by t.typname`)
).rows;

const functions = (
  await db.query<{ name: string; args: string; description: string | null }>(`
    select p.proname as name, pg_get_function_identity_arguments(p.oid) as args, obj_description(p.oid, 'pg_proc') as description
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' order by p.proname`)
).rows;

await db.close();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const byTable = <T extends { table_name: string }>(rows: T[], table: string) => rows.filter((r) => r.table_name === table);
const esc = (s: string | null | undefined) => (s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ").trim();
const code = (s: string) => `\`${s.replaceAll("`", "'")}\``;
const generatedNote = `> Generated by \`npm run db:docs\` from ${migrationFiles().length} migrations in \`supabase/migrations\`. Do not edit by hand.`;

const documented = new Set(GROUPS.flatMap((g) => g.tables));
const undocumented = tables.map((t) => t.table_name).filter((t) => !documented.has(t));
if (undocumented.length > 0) throw new Error(`Tables missing from GROUPS: ${undocumented.join(", ")}`);

const pkColumns = (table: string): Set<string> => {
  const pk = byTable(constraints, table).find((c) => c.type === "p");
  const m = pk?.definition.match(/PRIMARY KEY \((.+)\)/);
  return new Set(m ? m[1]!.split(",").map((s) => s.trim()) : []);
};
const fkColumns = (table: string): Set<string> => new Set(byTable(foreignKeys, table).flatMap((f) => f.columns));
const uniqueColumns = (table: string): Set<string> =>
  new Set(
    byTable(constraints, table)
      .filter((c) => c.type === "u")
      .flatMap((c) => (c.definition.match(/UNIQUE (?:NULLS NOT DISTINCT )?\((.+)\)/)?.[1] ?? "").split(",").map((s) => s.trim())),
  );

// ---------------------------------------------------------------------------
// ERD (Mermaid)
// ---------------------------------------------------------------------------
const mermaidType = (t: string) => t.replace(/\(.*\)/, "").replace(/\[\]$/, "_array").replace(/[^A-Za-z0-9_]/g, "_");

function erdEntity(table: string, full: boolean): string[] {
  const pk = pkColumns(table);
  const fk = fkColumns(table);
  const uk = uniqueColumns(table);
  const lines = [`  ${table} {`];
  for (const c of byTable(columns, table)) {
    const keys = [pk.has(c.column_name) && "PK", fk.has(c.column_name) && "FK", !pk.has(c.column_name) && uk.has(c.column_name) && "UK"].filter(Boolean);
    if (!full && keys.length === 0 && !["code", "name", "activity_id", "activity_name", "status", "data_date"].includes(c.column_name)) continue;
    lines.push(`    ${mermaidType(c.data_type)} ${c.column_name}${keys.length ? " " + keys.join(", ") : ""}`);
  }
  lines.push("  }");
  return lines;
}

function erdRelations(tablesInScope: Set<string>): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const fk of foreignKeys) {
    if (!tablesInScope.has(fk.table_name) || !tablesInScope.has(fk.ref_table)) continue;
    // Skip the project_id half of composite FKs when the same parent is also referenced directly.
    const label = fk.columns.filter((c) => c !== "project_id" || fk.columns.length === 1).join(", ") || "project_id";
    const key = `${fk.ref_table}|${fk.table_name}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const notNull = fk.columns.every((c) => byTable(columns, fk.table_name).find((x) => x.column_name === c)?.not_null);
    const isOneToOne = fk.table_name === "project_settings" && fk.columns.join() === "project_id";
    const left = notNull ? "||" : "|o";
    const right = isOneToOne ? "o|" : "o{";
    lines.push(`  ${fk.ref_table} ${left}--${right} ${fk.table_name} : "${label}"`);
  }
  return lines;
}

const erd: string[] = [
  "# ERD — O&G EPC Integrated Project Controls",
  "",
  generatedNote,
  "",
  "Every business table carries `project_id`; child tables reference their parents with composite foreign keys",
  "`(project_id, <parent>_id)` so that a row can never point to a record of another project.",
  "Relationships to `projects` (present on every table) are drawn only in the overview to keep the diagrams readable.",
  "",
  "## 1. Overview (keys only)",
  "",
  "```mermaid",
  "erDiagram",
  ...tables.flatMap((t) => erdEntity(t.table_name, false)),
  ...erdRelations(new Set(tables.map((t) => t.table_name))).filter((l) => !l.includes(`: "project_id"`) || l.startsWith("  projects")),
  "```",
  "",
];
for (const [i, group] of GROUPS.entries()) {
  const scope = new Set(group.tables);
  // Include direct parents for context.
  for (const fk of foreignKeys) if (scope.has(fk.table_name) && fk.ref_table !== "projects") scope.add(fk.ref_table);
  erd.push(
    `## ${i + 2}. ${group.title}`,
    "",
    "```mermaid",
    "erDiagram",
    ...group.tables.flatMap((t) => erdEntity(t, true)),
    ...[...scope].filter((t) => !group.tables.includes(t)).flatMap((t) => [`  ${t} {`, ...[...pkColumns(t)].map((c) => `    uuid ${c} PK`), "  }"]),
    ...erdRelations(scope).filter((l) => group.tables.some((t) => l.includes(` ${t} :`))),
    "```",
    "",
  );
}

// ---------------------------------------------------------------------------
// Data dictionary
// ---------------------------------------------------------------------------
const STANDARD_DESCRIPTIONS: Record<string, string> = {
  id: "Primary key.",
  project_id: "Owning project (row-level security scope).",
  created_at: "Row creation time (UTC).",
  updated_at: "Last modification time (UTC), stamped by trigger.",
  created_by: "User who created the row (auth.users).",
  code: "Short code, unique within the project.",
  name: "Display name.",
  description: "Free-text description.",
  sort_order: "Display order.",
  remarks: "Free-text remarks.",
  notes: "Free-text notes.",
  source_import_batch_id: "Import batch that created or last loaded the row.",
  import_batch_id: "Import batch that loaded the row.",
  reporting_period_id: "Reporting period the record belongs to.",
};

function describeColumn(table: string, c: Column, fkTarget: string | undefined): string {
  if (c.description) return c.description;
  const standard = STANDARD_DESCRIPTIONS[c.column_name];
  if (standard && !(c.column_name === "id" && table === "audit_log")) return standard;
  if (fkTarget) return `Reference to ${fkTarget.split(".")[0]}.`;
  return "";
}

const CONSTRAINT_TYPES: Record<string, string> = { p: "PRIMARY KEY", f: "FOREIGN KEY", u: "UNIQUE", c: "CHECK", x: "EXCLUDE" };
const ROLES = ["PROJECT_DIRECTOR", "PROJECT_MANAGER", "PLANNING_MANAGER", "PROJECT_PLANNER", "DISCIPLINE_ENGINEER", "PMC", "CLIENT", "VIEWER"] as const;
// Default permission matrix (public.role_permissions seed, migration 20261218000200; editable by a Super Admin).
const DEFAULT_PERMISSIONS: Record<(typeof ROLES)[number], readonly string[]> = {
  PROJECT_DIRECTOR: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
  PROJECT_MANAGER: ["VIEW_PROJECT", "APPROVE_REPORTS", "MANAGE_USERS", "EXPORT_DATA"],
  PLANNING_MANAGER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EDIT_BASELINE", "APPROVE_REPORTS", "EXPORT_DATA"],
  PROJECT_PLANNER: ["VIEW_PROJECT", "IMPORT_SCHEDULE", "UPDATE_PROGRESS", "EDIT_ACTIVITIES", "EXPORT_DATA"],
  DISCIPLINE_ENGINEER: ["VIEW_PROJECT", "UPDATE_PROGRESS", "EXPORT_DATA"],
  PMC: ["VIEW_PROJECT", "EXPORT_DATA"],
  CLIENT: ["VIEW_PROJECT", "EXPORT_DATA"],
  VIEWER: ["VIEW_PROJECT"],
};
/** RLS write function → permissions (any of) that pass it; extra roles passing it regardless of permissions. */
const WRITE_FN: Record<string, { permissions: readonly string[]; roles?: readonly string[] }> = {
  can_import_schedule: { permissions: ["IMPORT_SCHEDULE"] },
  can_update_progress: { permissions: ["UPDATE_PROGRESS", "IMPORT_SCHEDULE"] },
  can_admin_project: { permissions: ["MANAGE_USERS"] },
  can_manage_baselines: { permissions: ["EDIT_BASELINE"] },
  can_edit_schedule: { permissions: ["EDIT_ACTIVITIES", "IMPORT_SCHEDULE"] },
  can_manage_controls: { permissions: ["UPDATE_PROGRESS", "EDIT_ACTIVITIES", "IMPORT_SCHEDULE"], roles: ["PROJECT_MANAGER"] },
};
const passes = (fn: string, role: (typeof ROLES)[number]) => WRITE_FN[fn]!.permissions.some((p) => DEFAULT_PERMISSIONS[role].includes(p)) || (WRITE_FN[fn]!.roles ?? []).includes(role);

function writeAccess(table: string): { fn: string | null; ops: string } {
  const tablePolicies = byTable(policies, table).filter((p) => p.command !== "SELECT");
  if (tablePolicies.length === 0) return { fn: null, ops: "—" };
  const expr = tablePolicies.map((p) => `${p.using_expr ?? ""} ${p.check_expr ?? ""}`).join(" ");
  const fn = Object.keys(WRITE_FN).find((f) => expr.includes(f)) ?? null;
  const ops = [...new Set(tablePolicies.map((p) => p.command))].map((c) => (c === "ALL" ? "INSERT/UPDATE/DELETE" : c)).join(", ");
  return { fn, ops };
}
const SPECIAL = "S"; // Super Admin only

const dd: string[] = [
  "# Data Dictionary — O&G EPC Integrated Project Controls",
  "",
  generatedNote,
  "",
  "Conventions",
  "",
  "- Primary keys are `uuid` (`gen_random_uuid()`); `audit_log` uses a `bigint` identity.",
  "- Every table has `created_at` / `updated_at` (`timestamptz`, UTC); `updated_at` is stamped by trigger `set_updated_at`.",
  "- Every project-scoped table has `project_id` and is protected by Row Level Security (see §4).",
  "- Dates of the schedule are `date` (day precision); durations, lags and float are in working days of the activity calendar.",
  "- Percentages are `numeric(5,2)` within 0–100.",
  "- Primavera P6 source data is never modified in place: imports create an `import_batches` record and the",
  "  baseline/current schedule are separate (`schedule_baselines` vs `activities`).",
  "",
  "## Contents",
  "",
  "1. [Tables](#1-tables)",
  "2. [Enumerations](#2-enumerations)",
  "3. [Data integrity rules](#3-data-integrity-rules)",
  "4. [Authorization (RLS) matrix](#4-authorization-rls-matrix)",
  "5. [Database functions](#5-database-functions)",
  "",
  "## 1. Tables",
  "",
];

for (const group of GROUPS) {
  dd.push(`### ${group.title}`, "");
  for (const table of group.tables) {
    const info = tables.find((t) => t.table_name === table)!;
    const pk = pkColumns(table);
    const fkByColumn = new Map<string, string>();
    for (const fk of byTable(foreignKeys, table)) {
      fk.columns.forEach((c, i) => {
        if (c === "project_id" && fk.columns.length > 1) return;
        fkByColumn.set(c, `${fk.ref_table}.${fk.ref_columns[i]}`);
      });
    }
    dd.push(`#### \`${table}\``, "", esc(info.description) || "_No description._", "");
    dd.push("| Column | Type | Null | Default | Key | Description |", "|---|---|---|---|---|---|");
    for (const c of byTable(columns, table)) {
      const key = [pk.has(c.column_name) ? "PK" : "", fkByColumn.has(c.column_name) ? `FK → ${fkByColumn.get(c.column_name)}` : ""].filter(Boolean).join(", ");
      const def = c.generated ? `generated: ${code(c.generated)}` : c.default_value ? code(c.default_value) : "";
      dd.push(`| ${code(c.column_name)} | ${esc(c.data_type)} | ${c.not_null ? "NO" : "yes"} | ${esc(def)} | ${esc(key)} | ${esc(describeColumn(table, c, fkByColumn.get(c.column_name)))} |`);
    }
    const cons = byTable(constraints, table).filter((c) => c.type !== "p");
    if (cons.length) {
      dd.push("", "Constraints", "", "| Name | Type | Definition |", "|---|---|---|");
      for (const c of cons) dd.push(`| ${code(c.name)} | ${CONSTRAINT_TYPES[c.type] ?? c.type} | ${code(esc(c.definition))} |`);
    }
    const idx = byTable(indexes, table).filter((i) => !constraints.some((c) => c.name === i.name));
    if (idx.length) {
      dd.push("", "Indexes", "", "| Name | Definition |", "|---|---|");
      for (const i of idx) dd.push(`| ${code(i.name)} | ${code(esc(i.definition.replace(/ ON public\.\w+ USING btree/, "")))} |`);
    }
    const trg = byTable(triggers, table);
    if (trg.length) {
      dd.push("", "Triggers", "", "| Name | Definition |", "|---|---|");
      for (const t of trg) dd.push(`| ${code(t.name)} | ${code(esc(t.definition.replace(/^CREATE (CONSTRAINT )?TRIGGER \w+ /, "")))} |`);
    }
    dd.push("");
  }
}

dd.push("## 2. Enumerations", "", "| Type | Values |", "|---|---|");
for (const e of enums) dd.push(`| ${code(e.name)} | ${e.labels.map(code).join(", ")} |`);

dd.push(
  "",
  "## 3. Data integrity rules",
  "",
  "Rules are checked twice: before writing (TypeScript validator `src/lib/validation/schedule-integrity.ts`, used by imports",
  "in Phase 3/4 to return row/column error reports without writing anything) and in the database (constraints, triggers and",
  "`app.check_schedule_integrity(project_id)`, which reports issues of data already stored).",
  "",
  "| Rule | Severity | Description | Database enforcement |",
  "|---|---|---|---|",
  ...Object.values(INTEGRITY_RULES).map((r) => `| ${code(r.code)} | ${r.severity} | ${esc(r.description)} | ${esc(r.databaseEnforcement)} |`),
  "",
  "Other protections: locked baselines are immutable (`BASELINE_LOCKED`), `progress_updates` and `audit_log` are",
  "append-only (`HISTORY_IMMUTABLE`), committed import batches cannot contain errors and the same file cannot be committed",
  "twice for the same target.",
  "",
  "## 4. Authorization (RLS) matrix",
  "",
  "All tables have Row Level Security. Read access: every active member of the project (any role) and Super Admins. Users who",
  "are not members of a project see none of its rows; anonymous and deactivated users see nothing. Write access per table with",
  "the DEFAULT permission matrix (R = read only, W = write, S = Super Admin only; a Super Admin can write everything):",
  "",
  `| Table | Write operations | ${ROLES.join(" | ")} |`,
  `|---|---|${ROLES.map(() => "---").join("|")}|`,
);
for (const group of GROUPS) {
  for (const table of group.tables) {
    if (table === "projects") {
      dd.push(`| ${code(table)} | INSERT (Super Admin), UPDATE, DELETE (Manage Users) | ${ROLES.map((r) => (DEFAULT_PERMISSIONS[r].includes("MANAGE_USERS") ? "W" : "R")).join(" | ")} |`);
      continue;
    }
    if (table === "calendar_exceptions") {
      dd.push(`| ${code(table)} | ALL (through its calendar) | ${ROLES.map((r) => (passes("can_edit_schedule", r) ? "W" : "R")).join(" | ")} |`);
      continue;
    }
    if (table === "role_permissions" || table === "user_profiles") {
      dd.push(`| ${code(table)} | UPDATE (${table === "user_profiles" ? "own name / job title; flags by Super Admin" : "Super Admin"}) | ${ROLES.map(() => SPECIAL).join(" | ")} |`);
      continue;
    }
    const { fn, ops } = writeAccess(table);
    dd.push(`| ${code(table)} | ${ops} | ${ROLES.map((r) => (fn ? (passes(fn, r) ? "W" : "R") : ops === "—" ? "R" : SPECIAL)).join(" | ")} |`);
  }
}
dd.push(
  "",
  "Notes: `progress_updates` is insert-only (corrections are new revisions); `import_batches` cannot be deleted;",
  "`audit_log` and `security_events` are append-only (triggers / server). Roles are stored in `project_members` per project;",
  "permissions per role in `role_permissions` (checked by `app.has_permission`). Membership changes cannot grant or remove more",
  "than the actor holds (trigger `protect_project_members`). Approving a weighting configuration requires Edit Baseline;",
  "report review / approval requires Approve Reports (preparer ≠ reviewer ≠ approver); recovery approval: Project Manager / Director.",
  "",
  "## 5. Database functions",
  "",
  "| Function | Description |",
  "|---|---|",
  ...functions.map((f) => `| ${code(`app.${f.name}(${f.args})`)} | ${esc(f.description)} |`),
  "",
);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(new URL("erd.md", OUT_DIR), erd.join("\n"), "utf8");
writeFileSync(new URL("data-dictionary.md", OUT_DIR), dd.join("\n"), "utf8");
console.log(`Wrote docs/database/erd.md (${erd.length} lines) and docs/database/data-dictionary.md (${dd.length} lines)`);
