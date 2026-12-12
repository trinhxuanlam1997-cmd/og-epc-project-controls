/** Writes supabase/seed.sql from the SAMPLE DATA generator. Run: npm run db:seed */
import { writeFileSync } from "node:fs";
import { buildSeedPlan } from "@/lib/seed/build-seed";
import { renderSeedSql } from "@/lib/seed/render-seed-sql";

const target = new URL("../supabase/seed.sql", import.meta.url);
const plan = buildSeedPlan();
const sql = renderSeedSql(plan);
writeFileSync(target, sql, "utf8");

for (const step of plan.steps) {
  if (step.kind === "insert") console.log(`${step.table.padEnd(24)} ${String(step.rows.length).padStart(6)} rows`);
}
console.log(`\nWrote ${target.pathname} (${(sql.length / 1024).toFixed(0)} KiB)`);
