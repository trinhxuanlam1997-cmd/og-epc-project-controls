import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { buildReport } from "@/lib/services/reporting/report-builder";
import { isAvailable } from "@/lib/services/reporting/report-model";
import {
  decideReport,
  generateReportRevision,
  getReportRevision,
  listReportRevisions,
  saveEquipment,
  saveSiteRecord,
  setSiteRecordStatus,
} from "@/lib/services/reporting/report-service";
import { createTestDb } from "./helpers/harness";

const mk = (n: number, name: string): AppUser => ({ id: `00000000-0000-4000-8000-0000000000a${n}`, name, email: `${n}@x.test`, roleLabel: name });
const planner = mk(1, "Planner");
const planningManager = mk(2, "Planning Manager");
const pm = mk(3, "Project Manager");
const client = mk(4, "Client");
const pmc = mk(5, "PMC");

let pg: PGlite;
let db: Database;
let gpp: string;
const NO_FILTER = { disciplineId: null, areaId: null, contractorId: null };

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  const users = [planner, planningManager, pm, client, pmc];
  for (const u of users) await pg.query("insert into auth.users (id, email) values ($1, $2)", [u.id, u.email]);
  gpp = (await pg.query<{ id: string }>("select id from public.projects where code = 'SMP-GPP'")).rows[0]!.id;
  const roles = ["PROJECT_PLANNER", "PLANNING_MANAGER", "PROJECT_MANAGER", "CLIENT", "PMC"];
  for (const [i, u] of users.entries()) await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, $3)", [gpp, u.id, roles[i]]);
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("report content from confirmed data", () => {
  it("daily report: progress, HSE / equipment from confirmed records only, key activities, narrative", async () => {
    const r = await buildReport(db, planner, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", filter: NO_FILTER });
    expect(r).toMatchObject({ kind: "DAILY", period: { start: "2026-11-27", end: "2026-11-27" }, documentNumber: "SMP-GPP-DPR-20261127" });
    expect(r.progress.available).toBe(true);
    expect(r.progress.planned).toBeGreaterThan(r.progress.actual!);
    expect(isAvailable(r.hse) && r.hse.summary.period.days).toBe(1);
    expect(isAvailable(r.equipment) && r.equipment.confirmedDays).toBe(1);
    expect(isAvailable(r.keyActivities) && r.keyActivities.inProgress.length).toBeGreaterThan(0);
    expect(r.productivity!.quantities.length).toBeGreaterThan(0);
    expect(r.narrative.find((s) => s.key === "progress-behind")).toBeDefined();
    expect(r.dataBasis.join(" ")).toMatch(/CONFIRMED daily site records only/);

    // 25-Nov is a DRAFT day in the sample: excluded and reported as such.
    const draft = await buildReport(db, planner, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", periodEnd: "2026-11-25", filter: NO_FILTER });
    expect(draft.hse).toMatchObject({ available: false });
    expect(draft.equipment).toMatchObject({ available: false });
    expect(draft.exclusions.join(" ")).toContain("2026-11-25");
  });

  it("weekly report: period progress, S-curve, critical, look-ahead, recovery (approved only)", async () => {
    const r = await buildReport(db, planner, { projectId: gpp, kind: "WEEKLY", dataDate: "2026-11-27", filter: NO_FILTER });
    expect(r.period).toEqual({ start: "2026-11-21", end: "2026-11-27" });
    expect(r.progress.plannedInPeriod).toBeGreaterThan(0);
    expect(r.progress.periodFrom).toBe("2026-11-20");
    expect(r.sCurve!.length).toBeGreaterThan(20);
    expect(isAvailable(r.critical) && r.critical.items.length).toBeGreaterThan(0);
    expect(isAvailable(r.lookahead) && r.lookahead.to).toBe("2026-12-18");
    const rec = r.recovery!;
    expect(isAvailable(rec) && rec.items.map((i) => i.status).sort()).toEqual(["APPROVED", "COMPLETED", "IN_PROGRESS"]);
    expect(isAvailable(rec) && rec.awaitingApproval.map((i) => i.status)).toEqual(["PROPOSED"]);
    // Delay causes: only recorded factors, else explicitly "not recorded".
    for (const s of r.narrative.filter((x) => x.key.startsWith("delay-factors-"))) expect(s.evidence.length).toBeGreaterThan(0);
    // Phase 12: material shortage (look-ahead), top risks at the data date, overdue mitigation actions.
    const mat = r.materials!;
    expect(isAvailable(mat) && mat.items).toBeGreaterThan(0);
    expect(isAvailable(mat) && mat.shortages.every((x) => x.shortage > 0 && x.needDate !== null && x.needDate <= mat.lookaheadTo)).toBe(true);
    const risks = r.risks!;
    expect(risks.top.length).toBeGreaterThan(0);
    expect(risks.top.every((t) => t.rating && t.score === t.probability * t.impact && ["OPEN", "MITIGATING"].includes(t.status))).toBe(true);
    expect(risks.top.map((t) => t.score)).toEqual([...risks.top.map((t) => t.score)].sort((a, b) => b - a));
    expect(risks.overdueActions!.length).toBeGreaterThan(0);
    expect(risks.overdueActions!.every((a) => a.dueDate < "2026-11-27" && a.daysOverdue > 0)).toBe(true);
    expect(r.narrative.some((x) => x.key === "risks-active")).toBe(true);
    expect(r.narrative.some((x) => x.key.startsWith("materials-"))).toBe(true);
  });

  it("monthly report: baseline vs current, CPA, delay analysis with evidence, risks", async () => {
    const r = await buildReport(db, planner, { projectId: gpp, kind: "MONTHLY", dataDate: "2026-11-27", filter: NO_FILTER });
    expect(r.period).toEqual({ start: "2026-11-01", end: "2026-11-27" });
    expect(isAvailable(r.baseline) && r.baseline.baselineFinish).toBeTruthy();
    expect(isAvailable(r.criticalPath) && r.criticalPath.equivalence).toBeTruthy();
    expect(isAvailable(r.delays) && r.delays.items.length).toBeGreaterThan(0);
    expect(r.risks!.byStatus.reduce((s, x) => s + x.count, 0)).toBeGreaterThan(0);
    expect(r.scheduleVariance!.trend.every((t) => t.actual !== null)).toBe(true);
  });

  it("older data date: schedule-register sections are not produced (no current-state leakage)", async () => {
    const r = await buildReport(db, planner, { projectId: gpp, kind: "WEEKLY", dataDate: "2026-10-30", filter: NO_FILTER });
    expect(r.critical).toMatchObject({ available: false });
    expect(r.recovery).toMatchObject({ available: false });
    expect(r.materials).toMatchObject({ available: false });
    // Risks use the review history at that date: no review after it is used.
    expect(r.risks!.top.length).toBeGreaterThan(0);
    expect(r.narrative.some((s) => s.key.startsWith("gap-"))).toBe(true);
  });

  it("filters: discipline scope narrows progress, quantities and constraints; HSE is site-wide", async () => {
    const piping = (await pg.query<{ id: string }>("select id from public.disciplines where project_id = $1 and code = 'PIP'", [gpp])).rows[0]!.id;
    const r = await buildReport(db, planner, { projectId: gpp, kind: "WEEKLY", dataDate: "2026-11-27", filter: { ...NO_FILTER, disciplineId: piping } });
    expect(r.scope).toMatchObject({ filtered: true, label: "Discipline: Piping" });
    expect(r.productivity!.quantities.every((q) => q.discipline === "Piping")).toBe(true);
    expect(isAvailable(r.critical) && r.critical.items.every((c) => c.discipline === "Piping")).toBe(true);
    await expect(buildReport(db, planner, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", periodEnd: "2026-11-28", filter: NO_FILTER })).rejects.toThrow(/after the data date/);
  });
});

describe("revision workflow and permissions", () => {
  it("prepared → reviewed → approved with segregation of duties; content frozen", async () => {
    const { id, revision } = await generateReportRevision(db, planner, { projectId: gpp, kind: "WEEKLY", dataDate: "2026-11-27", filter: NO_FILTER }, "Week 48 report");
    expect(revision).toBe(0);
    expect((await generateReportRevision(db, planner, { projectId: gpp, kind: "WEEKLY", dataDate: "2026-11-27", filter: NO_FILTER }, null)).revision).toBe(1);

    await expect(decideReport(db, planner, gpp, id, "REVIEW", null)).rejects.toThrow(/permission|row-level|not allowed/i);
    await expect(decideReport(db, pm, gpp, id, "APPROVE", null)).rejects.toThrow(/only a REVIEWED/);
    await decideReport(db, planningManager, gpp, id, "REVIEW", "Checked");
    await expect(decideReport(db, planningManager, gpp, id, "APPROVE", null)).rejects.toThrow(/approver|permission/i);
    await decideReport(db, pm, gpp, id, "APPROVE", null);
    const rev = (await getReportRevision(db, planner, gpp, id))!;
    expect(rev).toMatchObject({ status: "APPROVED", preparedByName: "Planner", reviewedByName: "Planning Manager", approvedByName: "Project Manager", revision: 0 });
    expect(rev.content.documentNumber).toBe("SMP-GPP-WPR-20261127");

    // Immutable after approval (also at SQL level).
    await expect(pg.query("update public.project_reports set title = 'x' where id = $1", [id])).rejects.toThrow(/REPORT_IMMUTABLE/);
  });

  it("the preparer cannot review; rejection needs a comment; Client sees approved revisions only", async () => {
    const pmPrepared = await generateReportRevision(db, pm, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", filter: NO_FILTER }, null);
    const own = await generateReportRevision(db, planningManager, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", filter: NO_FILTER }, null);
    await expect(decideReport(db, planningManager, gpp, own.id, "REVIEW", null)).rejects.toThrow(/own report|permission/i);
    await expect(decideReport(db, planningManager, gpp, pmPrepared.id, "REJECT", " ")).rejects.toThrow(/comment is required/);
    expect(await decideReport(db, planningManager, gpp, pmPrepared.id, "REJECT", "Manpower figures to be rechecked")).toBe("REJECTED");
    await expect(generateReportRevision(db, client, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", filter: NO_FILTER }, null)).rejects.toThrow(/row-level security/);

    const forClient = await listReportRevisions(db, client, gpp);
    expect(forClient.length).toBeGreaterThan(0);
    expect(forClient.every((r) => r.status === "APPROVED")).toBe(true);
    expect((await listReportRevisions(db, pmc, gpp)).some((r) => r.status !== "APPROVED")).toBe(true);
  });
});

describe("daily site records", () => {
  it("draft → confirmed locks the day (equipment included); reopen by Planning Manager only", async () => {
    const day = "2026-11-25"; // DRAFT in the sample
    await saveSiteRecord(db, planner, gpp, { reportDate: day, weather: "Sunny", manhoursWorked: 8000, lti: 0, recordable: 0, firstAid: 1, nearMiss: 0, observations: 10, toolboxTalks: 9, permits: 15, hseRemarks: null, siteRemarks: null });
    await saveEquipment(db, planner, gpp, { reportDate: day, type: "Concrete pump", description: null, contractorId: null, planned: 1, onSite: 1, working: 1, breakdown: 0, hours: 8, remarks: null });
    await setSiteRecordStatus(db, planner, gpp, day, "CONFIRMED");
    await expect(saveSiteRecord(db, planner, gpp, { reportDate: day, weather: "Rain", manhoursWorked: 1, lti: 0, recordable: 0, firstAid: 0, nearMiss: 0, observations: 0, toolboxTalks: 0, permits: 0, hseRemarks: null, siteRemarks: null })).rejects.toThrow(/SITE_RECORD_LOCKED/);
    await expect(saveEquipment(db, planner, gpp, { reportDate: day, type: "Generator", description: null, contractorId: null, planned: 1, onSite: 1, working: 1, breakdown: 0, hours: null, remarks: null })).rejects.toThrow(/SITE_RECORD_LOCKED/);
    await expect(setSiteRecordStatus(db, planner, gpp, day, "DRAFT")).rejects.toThrow(/Planning Manager|permission/i);
    await setSiteRecordStatus(db, planningManager, gpp, day, "DRAFT");

    const r = await buildReport(db, planner, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", periodEnd: day, filter: NO_FILTER });
    expect(r.hse).toMatchObject({ available: false }); // reopened = draft again
    await setSiteRecordStatus(db, planner, gpp, day, "CONFIRMED");
    const r2 = await buildReport(db, planner, { projectId: gpp, kind: "DAILY", dataDate: "2026-11-27", periodEnd: day, filter: NO_FILTER });
    expect(isAvailable(r2.hse) && r2.hse.summary.period.manhours).toBe(8000);
    expect(isAvailable(r2.equipment) && r2.equipment.rows.some((e) => e.type === "Concrete pump")).toBe(true);
    await expect(saveSiteRecord(db, planner, gpp, { reportDate: "2026-12-01", weather: null, manhoursWorked: 1, lti: 0, recordable: 0, firstAid: 0, nearMiss: 0, observations: 0, toolboxTalks: 0, permits: 0, hseRemarks: null, siteRemarks: null })).rejects.toThrow(/after the project data date/);
  });
});

describe("Excel export", () => {
  it("cover with revision / signatures / narrative and one sheet per section", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const { buildReportWorkbook } = await import("@/lib/exporters/report-export");
    const { workbookToBuffer } = await import("@/lib/exporters/excel-writer");
    const { previewIssueInfo } = await import("@/lib/services/reporting/report-params");
    const model = await buildReport(db, planner, { projectId: gpp, kind: "MONTHLY", dataDate: "2026-11-27", filter: NO_FILTER });
    const issue = { ...previewIssueInfo(model), preview: false, revision: "Rev 2", status: "APPROVED – ISSUED", reviewedBy: { name: "PM Reviewer", at: "2026-11-28T08:00:00Z" }, approvedBy: { name: "Director", at: "2026-11-29T08:00:00Z" } };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await workbookToBuffer(buildReportWorkbook(model, issue, null))) as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(names[0]).toBe("Cover");
    expect(names).toEqual(expect.arrayContaining(["S-Curve", "Disciplines", "Baseline vs current", "Delay analysis", "Risks", "Milestones", "Recovery actions"]));
    const cover: string[] = [];
    wb.getWorksheet("Cover")!.eachRow((r) => cover.push((r.values as unknown[]).filter(Boolean).join(" | ")));
    const text = cover.join("\n");
    expect(text).toContain("Monthly Progress Report");
    expect(text).toContain("SMP-GPP-MPR-20261127 | Revision | Rev 2");
    expect(text).toMatch(/Reviewed By \| PM Reviewer/);
    expect(text).toMatch(/Approved By \| Director/);
    expect(text).toContain("Data basis (confirmed data only)");
    expect(text).toContain("SAMPLE DATA project");
  });
});
