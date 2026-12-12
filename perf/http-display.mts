/**
 * Display benchmark over HTTP against a RUNNING production build (`next start`), using the real
 * API routes: sign in → create project → inspect / preview / commit a SYNTHETIC schedule →
 * weighting (EQUAL) create + approve → time page loads (server render, full HTML) and API calls.
 *
 * Usage (local stand-in, separate database directory – never against a real deployment):
 *   node --import ./scripts/register-ts.mjs perf/http-display.mts <baseUrl> <email> <activities> <relationships>
 * Password: env PERF_PASSWORD (test account of the local database). Results: docs/acceptance/display-results.json
 */
import { writeFileSync } from "node:fs";
import { buildSyntheticSchedule, syntheticSpanDays, syntheticWorkbook } from "@/lib/sample-data/synthetic-schedule";

const [base = "http://localhost:3100", email = "admin@local.test", nArg = "10000", rArg = "50000"] = process.argv.slice(2);
const password = process.env.PERF_PASSWORD ?? "";
const n = Number(nArg);
const r = Number(rArg);
let cookie = "";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), cookie }, redirect: "manual" });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  return res;
}
async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await call(path, init);
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${body.error ?? ""}`);
  return body;
}
async function timed<T>(label: string, fn: () => Promise<T>, out: Record<string, number>): Promise<T> {
  const t = performance.now();
  const v = await fn();
  out[label] = Math.round(performance.now() - t);
  process.stdout.write(`  ${label}: ${out[label]} ms\n`);
  return v;
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const ms: Record<string, number> = {};
await json("/api/auth/login", post({ email, password }));
const code = `HTTP-${n}`;
const dataDate = new Date(Date.parse("2026-01-01T00:00:00Z") + Math.round(syntheticSpanDays(n) * 0.4) * 86_400_000).toISOString().slice(0, 10);
const { project } = await json<{ project: { id: string } }>("/api/projects", post({ code, name: `${code} SYNTHETIC`, startDate: "2026-01-01", plannedFinishDate: "2029-12-31" }));
const bytes = await syntheticWorkbook(buildSyntheticSchedule({ projectCode: code, activities: n, relationships: r, dataDate, projectStart: "2026-01-01" }), code);
const file = () => new File([bytes as Uint8Array<ArrayBuffer>], `${code}.xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });

const form = (extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("file", file());
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};
const info = await timed("import inspect (upload + read)", () => json<{ sheets: { name: string; detectedType: string | null; mapping: unknown }[] }>("/api/import/inspect", { method: "POST", body: form() }), ms);
const request = JSON.stringify({ projectId: project.id, dataDate, mode: "INITIAL_IMPORT", fileName: `${code}.xlsx`, selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType, mapping: s.mapping })) });
const preview = await timed("import preview (validate + diff)", () => json<{ stateToken: string; canCommit: boolean }>("/api/import/preview", { method: "POST", body: form({ request }) }), ms);
if (!preview.canCommit) throw new Error("Preview reports errors");
await timed("import commit", () => json("/api/import/commit", { method: "POST", body: form({ request, stateToken: preview.stateToken }) }), ms);
const draft = await json<{ config: { id: string } }>("/api/weighting", post({ projectId: project.id, settings: { name: "Equal", activityWeightMethod: "EQUAL", groupDimension: "NONE", actualProgressBasis: "PHYSICAL", plannedProgressMethod: "LINEAR_WORKING_DAYS", plannedDatesSource: "ACTIVITY_BL_DATES" } }));
await json(`/api/weighting/${draft.config.id}/approve`, { method: "POST" });

const q = `?project=${encodeURIComponent(code)}&date=${dataDate}`;
const pages = ["/executive-summary", "/schedule-management", "/critical-path", "/construction", "/manpower", "/constraint-register", "/progress-reports"];
for (const p of pages) {
  for (const round of ["cold", "warm"]) {
    await timed(`page ${p} (${round})`, async () => {
      const res = await call(p + q);
      const html = await res.text();
      if (res.status !== 200) throw new Error(`${p}: HTTP ${res.status}`);
      return html.length;
    }, ms);
  }
}
await timed("export activities (xlsx)", async () => (await call(`/api/export/activities?project=${project.id}`)).arrayBuffer(), ms);

writeFileSync(
  new URL("../docs/acceptance/display-results.json", import.meta.url),
  JSON.stringify({ generatedAt: new Date().toISOString(), target: "next start (production build), local PGlite database, local auth", activities: n, relationships: r, dataDate, ms }, null, 2),
);
console.log("Wrote docs/acceptance/display-results.json");
