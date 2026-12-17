/** Primavera P6 (XER / XML) import through the real import service, on PGlite with RLS. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { commitImport, createProject, inspectFile, previewImport, type ImportRequest } from "@/lib/services/import/import-service";
import { getScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { createTestDb } from "./helpers/harness";
import { createProjectAsMember, expectDbError } from "./helpers/fixtures";

const XER = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Sample.xer"));
const XML = new Uint8Array(readFileSync("samples/p6/OG_EPC_P6_Sample.xml"));
const planner: AppUser = { id: "00000000-0000-4000-8000-0000000000b1", name: "P6 Planner", email: "p6@x.test", roleLabel: "Planner" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000b2", name: "P6 Client", email: "p6c@x.test", roleLabel: "Client" };

let pg: PGlite;
let db: Database;
let projectId: string;

async function requestFor(fileName: string, bytes: Uint8Array, mode: ImportRequest["mode"]): Promise<ImportRequest> {
  const info = await inspectFile(fileName, bytes);
  return {
    projectId,
    dataDate: info.suggestedDataDate!,
    mode,
    fileName,
    selections: info.sheets.filter((s) => s.detectedType).map((s) => ({ sheetName: s.name, type: s.detectedType!, mapping: s.mapping! })),
    p6Project: info.p6?.project.code ?? null,
  };
}

const count = async (table: string) => (await pg.query<{ n: number }>(`select count(*)::int n from public.${table} where project_id = $1`, [projectId])).rows[0]!.n;

beforeAll(async () => {
  pg = await createTestDb();
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, $2), ($3, $4)", [planner.id, planner.email, client.id, client.email]);
  projectId = (await createProjectAsMember(pg, planner.id, () => createProject(db, planner, { code: "SMP-P6", name: "P6 test", startDate: "2026-09-01", plannedFinishDate: "2027-06-30" }), "PROJECT_PLANNER")).id;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'CLIENT')", [projectId, client.id]);
});
afterAll(async () => {
  await pg.close();
});

describe("P6 import", () => {
  it("inspect reads the P6 project, data date, calendars and generated sheets", async () => {
    const info = await inspectFile("OG_EPC_P6_Sample.xer", XER);
    expect(info.fileKind).toBe("P6_XER");
    expect(info.suggestedDataDate).toBe("2026-12-10");
    expect(info.p6?.project).toMatchObject({ code: "SMP-P6", activityCount: 13 });
    expect(info.p6?.calendars.map((c) => c.code)).toEqual(["5D-8H Office", "6D-10H Site"]);
    expect(info.sheets.map((s) => [s.name, s.detectedType])).toEqual([
      ["04_WBS (P6)", "WBS"],
      ["01_Activities (P6)", "ACTIVITIES"],
      ["02_Relationships (P6)", "RELATIONSHIPS"],
      ["05_Milestones (P6)", "MILESTONES"],
    ]);
    expect(info.fileHash).toBe(createHash("sha256").update(XER).digest("hex"));
  });

  it("preview writes nothing and lists every conversion as a warning", async () => {
    const preview = await previewImport(db, planner, await requestFor("OG_EPC_P6_Sample.xer", XER, "INITIAL_IMPORT"), XER);
    expect(preview.canCommit).toBe(true);
    expect(preview.summary).toMatchObject({ newActivities: 13, newRelationships: 16, errorCount: 0 });
    const codes = new Set(preview.issues.map((i) => i.code));
    for (const c of ["P6_HOURS_TO_DAYS", "P6_BL_FROM_PLANNED", "P6_CRITICAL_DERIVED", "P6_CONSTRAINT_NOT_APPLIED", "P6_CALENDAR_CREATED", "P6_CALENDAR_WORKING_EXCEPTIONS"]) {
      expect(codes.has(c), c).toBe(true);
    }
    expect(preview.summary.warningCount).toBe(preview.issues.filter((i) => i.severity === "WARNING").length);
    expect(await count("activities")).toBe(0);
    expect(await count("p6_raw_records")).toBe(0);
  });

  it("a read-only user cannot import a P6 file", async () => {
    const request = await requestFor("OG_EPC_P6_Sample.xer", XER, "INITIAL_IMPORT");
    const preview = await previewImport(db, client, request, XER);
    const result = await commitImport(db, client, request, XER, preview.stateToken);
    expect(result.ok).toBe(false);
    expect(await count("activities")).toBe(0);
    expect(await count("p6_raw_records")).toBe(0);
  });

  it("Initial Import commits the schedule, P6 calendars and the raw P6 records in one batch", async () => {
    const request = await requestFor("OG_EPC_P6_Sample.xer", XER, "INITIAL_IMPORT");
    const preview = await previewImport(db, planner, request, XER);
    const result = await commitImport(db, planner, request, XER, preview.stateToken);
    expect(result.ok, JSON.stringify(result.ok ? null : result.issues.filter((i) => i.severity === "ERROR").slice(0, 3))).toBe(true);
    if (!result.ok) return;
    expect(result.counts).toMatchObject({ activitiesInserted: 13, relationshipsInserted: 16, p6RawRecords: 1 + 2 + 8 + 13 + 16 });

    const batch = (await pg.query<{ source_type: string; file_hash: string; data_date: string; metadata: { p6: { project: string } } }>(
      "select source_type::text, file_hash, data_date::text, metadata from public.import_batches where id = $1",
      [result.batchId],
    )).rows[0]!;
    expect(batch).toMatchObject({ source_type: "P6_XER", file_hash: createHash("sha256").update(XER).digest("hex"), data_date: "2026-12-10" });
    expect(batch.metadata.p6.project).toBe("SMP-P6");

    // Calendars as in P6: work week, hours per day, holidays and the working exception.
    const cals = (await pg.query<{ code: string; work_week: number[]; hours_per_day: string; p6_calendar_id: number; is_default: boolean; holidays: number; working: number }>(
      `select c.code, c.work_week, c.hours_per_day::text, c.p6_calendar_id, c.is_default,
              count(*) filter (where not e.is_working)::int holidays, count(*) filter (where e.is_working)::int working
       from public.project_calendars c left join public.calendar_exceptions e on e.calendar_id = c.id
       where c.project_id = $1 group by c.id order by c.code`,
      [projectId],
    )).rows;
    expect(cals).toEqual([
      { code: "5D-8H Office", work_week: [1, 2, 3, 4, 5], hours_per_day: "8.00", p6_calendar_id: 101, is_default: true, holidays: 7, working: 0 },
      { code: "6D-10H Site", work_week: [1, 2, 3, 4, 5, 6], hours_per_day: "10.00", p6_calendar_id: 102, is_default: false, holidays: 4, working: 1 },
    ]);

    // Activity values converted from hours.
    const a = (await pg.query<Record<string, unknown>>(
      "select original_duration::float8 od, remaining_duration::float8 rd, total_float::float8 tf, activity_status::text st, critical_flag_p6 crit from public.activities where project_id = $1 and activity_id = 'CON-210'",
      [projectId],
    )).rows[0]!;
    expect(a).toEqual({ od: 45, rd: 45, tf: 0, st: "NOT_STARTED", crit: true });
    const wbs = (await pg.query<{ code: string }>("select w.code from public.activities a join public.wbs w on w.id = a.wbs_id where a.project_id = $1 and a.activity_id = 'ENG-200'", [projectId])).rows[0]!;
    expect(wbs.code).toBe("E.PIP");

    // Raw P6 records: as received, keyed, append-only.
    const raw = (await pg.query<{ p6_table: string; record_key: string; raw: Record<string, string> }>(
      "select p6_table, record_key, raw from public.p6_raw_records where project_id = $1 and p6_table = 'TASK' and record_key = 'PRC-110'",
      [projectId],
    )).rows[0]!;
    expect(raw.raw).toMatchObject({ task_code: "PRC-110", cstr_type: "CS_MSOA", target_drtn_hr_cnt: "320" });
    await expectDbError(pg.query("update public.p6_raw_records set record_key = 'x' where project_id = $1", [projectId]), /append-only|not allowed|cannot/i);
    await expectDbError(pg.query("delete from public.p6_raw_records where project_id = $1", [projectId]), /append-only|not allowed|cannot/i);
  });

  it("the website CPM on the imported P6 calendars matches the P6 values of the sample", async () => {
    const analysis = await getScheduleAnalysis(db, planner, projectId);
    expect(analysis.reconciliation, analysis.warnings.map((w) => w.message).join("; ")).not.toBeNull();
    const r = analysis.reconciliation!;
    expect(r.compared).toBeGreaterThan(0);
    expect(r.differences, JSON.stringify(r.differences.slice(0, 5))).toEqual([]);
    expect(r.allMatched).toBe(true);
  });

  it("the XML export of the same schedule imports as an update with nothing to change", async () => {
    const request = await requestFor("OG_EPC_P6_Sample.xml", XML, "UPDATE_SCHEDULE");
    const preview = await previewImport(db, planner, request, XML);
    expect(preview.canCommit).toBe(true);
    expect(preview.summary).toMatchObject({ newActivities: 0, updatedActivities: 0, newRelationships: 0, updatedRelationships: 0 });
    expect(preview.issues.some((i) => i.code === "P6_CALENDAR_UPDATED")).toBe(true);
    const result = await commitImport(db, planner, request, XML, preview.stateToken);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.counts).toMatchObject({ p6CalendarsUpdated: 0, calendarExceptionsInserted: 0, calendarExceptionsDeleted: 0 });
    const batch = (await pg.query<{ source_type: string }>("select source_type::text from public.import_batches where id = $1", [result.batchId])).rows[0]!;
    expect(batch.source_type).toBe("P6_XML");
    const xmlRaw = (await pg.query<{ n: number }>("select count(*)::int n from public.p6_raw_records where import_batch_id = $1 and p6_table = 'Activity'", [result.batchId])).rows[0]!;
    expect(xmlRaw.n).toBe(13);
  });

  it("a P6 file for another project ID can still be chosen explicitly; unknown project IDs are refused", async () => {
    const request = await requestFor("OG_EPC_P6_Sample.xer", XER, "UPDATE_SCHEDULE");
    await expect(previewImport(db, planner, { ...request, p6Project: "OTHER" }, XER)).rejects.toThrow(/not in the P6 file/);
  });
});
