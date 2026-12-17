import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { buildRegisterWorkbook } from "@/lib/exporters/register-template";
import { workbookToBuffer } from "@/lib/exporters/excel-writer";
import { readWorkbook } from "@/lib/importers/excel-reader";
import { defaultRegisterSelections, inspectRegisterWorkbook } from "@/lib/importers/register/register-pipeline";
import { REGISTER_SHEET_DEFS } from "@/lib/importers/register/register-sheets";
import { buildRegisterSampleRows } from "@/lib/sample-data/register-sample";
import { commitRegisterImport, inspectRegisterFile, previewRegisterImport } from "@/lib/services/import/register-import-service";
import { createTestDb } from "./helpers/harness";

const planner: AppUser = { id: "00000000-0000-4000-8000-0000000000a7", name: "Planner", email: "p@x.test", roleLabel: "Planner" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000a8", name: "Client", email: "c@x.test", roleLabel: "Client" };
const SAMPLE_FILE = "public/templates/OG_EPC_Site_Register_Sample_Data.xlsx";

let pg: PGlite;
let db: Database;
let gpp: string;
let dataDate: string;

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, 'p'), ($2, 'c')", [planner.id, client.id]);
  const p = (await pg.query<{ id: string; d: string }>("select id, current_data_date::text d from public.projects where code = 'SMP-GPP'")).rows[0]!;
  gpp = p.id;
  dataDate = p.d;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER'), ($1, $3, 'CLIENT')", [gpp, planner.id, client.id]);
}, 120_000);
afterAll(async () => {
  await pg.close();
});

const bytesOf = (path: string) => new Uint8Array(readFileSync(path));

async function request(bytes: Uint8Array, fileName = "OG_EPC_Site_Register_Sample_Data.xlsx") {
  const info = await inspectRegisterFile(fileName, bytes);
  return { projectId: gpp, fileName, selections: defaultRegisterSelections(info.sheets) };
}

describe("template files", () => {
  it("the blank template and the SAMPLE file in public/templates match the generator", async () => {
    const blank = await readWorkbook(bytesOf("public/templates/OG_EPC_Site_Register_Template.xlsx"));
    expect(inspectRegisterWorkbook(blank).filter((s) => s.detectedType).map((s) => s.detectedType).sort()).toEqual(Object.keys(REGISTER_SHEET_DEFS).sort());
    const generated = await readWorkbook(await workbookToBuffer(buildRegisterWorkbook({ sample: buildRegisterSampleRows() })));
    const stored = await readWorkbook(bytesOf(SAMPLE_FILE));
    const cells = (wb: typeof stored) => wb.sheets.map((s) => [s.name, s.rows.map((r) => [...r.cells.values()].map((c) => (c.value instanceof Date ? c.value.toISOString() : c.value)))]);
    expect(cells(stored)).toEqual(cells(generated));
  });
});

describe("register import", () => {
  it("the SAMPLE file validates without error and imports in one transaction", async () => {
    const bytes = bytesOf(SAMPLE_FILE);
    const req = await request(bytes);
    expect(req.selections).toHaveLength(7);
    const preview = await previewRegisterImport(db, planner, req, bytes);
    expect(preview.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(preview.canCommit).toBe(true);
    expect(preview.issues.some((i) => i.code === "RECORD_REPLACED")).toBe(true); // quantities of the DRAFT day
    const result = await commitRegisterImport(db, planner, req, bytes, preview.stateToken);
    if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
    if (!result.ok) return;

    const batch = (await pg.query<Record<string, unknown>>("select status::text, target::text, source_type::text, data_date::text as d, total_rows from public.import_batches where id = $1", [result.batchId])).rows[0]!;
    expect(batch).toMatchObject({ status: "COMMITTED", target: "REGISTER", source_type: "EXCEL", d: dataDate });
    const raw = (await pg.query<{ n: number }>("select count(*)::int n from public.import_rows where import_batch_id = $1", [result.batchId])).rows[0]!.n;
    expect(raw).toBe(batch.total_rows);
    const items = (await pg.query<{ code: string }>("select code from public.material_items where project_id = $1 and code like 'MTO-IMP-%' order by code", [gpp])).rows;
    expect(items.map((i) => i.code)).toEqual(["MTO-IMP-001", "MTO-IMP-002"]);
    expect((await pg.query<{ n: number }>("select count(*)::int n from public.material_transactions t join public.material_items m on m.id = t.material_id where m.code like 'MTO-IMP-%'")).rows[0]!.n).toBe(3);
    const risk = (await pg.query<{ id: string; status: string }>("select id, status::text from public.risks where project_id = $1 and code = 'RSK-101'", [gpp])).rows[0]!;
    expect(risk.status).toBe("OPEN");
    expect((await pg.query("select 1 from public.risk_reviews where risk_id = $1 and review_date = $2", [risk.id, dataDate])).rows).toHaveLength(1);
    const site = (await pg.query<{ status: string; first_aid_count: number }>("select status::text, first_aid_count from public.daily_site_records where project_id = $1 and report_date = ($2::date - 2)", [gpp, dataDate])).rows[0]!;
    expect(site).toEqual({ status: "DRAFT", first_aid_count: 1 });
    // The audit trail records the import changes (who, old → new).
    expect((await pg.query("select 1 from public.audit_log where table_name = 'quantity_progress' and action = 'UPDATE'")).rows.length).toBeGreaterThan(0);
  });

  it("the same file again: movements are refused as already recorded, nothing is written", async () => {
    const bytes = bytesOf(SAMPLE_FILE);
    const req = await request(bytes);
    const preview = await previewRegisterImport(db, planner, req, bytes);
    expect(preview.canCommit).toBe(false);
    expect(preview.issues.filter((i) => i.code === "DUPLICATE_MOVEMENT")).toHaveLength(3);
    const result = await commitRegisterImport(db, planner, req, bytes, preview.stateToken);
    expect(result).toMatchObject({ ok: false, reason: "VALIDATION" });
    if (result.ok) return;
    expect((await pg.query<{ status: string }>("select status::text from public.import_batches where id = $1", [result.batchId])).rows[0]!.status).toBe("FAILED");
  });

  it("a CONFIRMED day is refused; a stale preview is refused and writes nothing", async () => {
    const day = (await pg.query<{ d: string }>("select max(report_date)::text d from public.daily_site_records where project_id = $1 and status = 'CONFIRMED'", [gpp])).rows[0]!.d;
    const wb = buildRegisterWorkbook({
      sample: {
        projectCode: "SMP-GPP",
        dataDate,
        rows: {
          SITE_RECORDS: [{ reportDate: day, manhoursWorked: 100 }],
          RISKS: [{ code: "RSK-201", title: "Test", probability: 2, impact: 2, status: "OPEN", identifiedDate: dataDate }],
        },
      },
    });
    const bytes = await workbookToBuffer(wb);
    const req = await request(bytes, "confirmed.xlsx");
    const preview = await previewRegisterImport(db, planner, req, bytes);
    expect(preview.issues.filter((i) => i.severity === "ERROR").map((i) => i.code)).toEqual(["SITE_DAY_CONFIRMED"]);

    // Only the risk: valid, but the project changes after the preview → STALE.
    const riskOnly = { ...req, selections: req.selections.filter((s) => s.type === "RISKS") };
    const ok = await previewRegisterImport(db, planner, riskOnly, bytes);
    expect(ok.canCommit).toBe(true);
    await pg.query("update public.risks set owner = 'changed' where project_id = $1 and code = 'RSK-101'", [gpp]);
    expect(await commitRegisterImport(db, planner, riskOnly, bytes, ok.stateToken)).toMatchObject({ ok: false, reason: "STALE" });
    expect((await pg.query("select 1 from public.risks where code = 'RSK-201'")).rows).toHaveLength(0);
  });

  it("a client cannot import (no import batch can be written)", async () => {
    const bytes = bytesOf(SAMPLE_FILE);
    const req = await request(bytes);
    const preview = await previewRegisterImport(db, client, req, bytes);
    const result = await commitRegisterImport(db, client, req, bytes, preview.stateToken);
    expect(result.ok).toBe(false);
  });
});
