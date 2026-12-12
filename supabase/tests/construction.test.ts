import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import {
  addStandardDisciplines,
  approveRecoveryAction,
  recordQuantityProgress,
  saveConstraint,
  saveManpower,
  saveQuantity,
  saveRecoveryAction,
  saveWorkfrontCheck,
} from "@/lib/services/construction/construction-mutations";
import { getConstructionData } from "@/lib/services/construction/construction-service";
import { createProject } from "@/lib/services/import/import-service";
import { createTestDb } from "./helpers/harness";

const engineer: AppUser = { id: "00000000-0000-4000-8000-0000000000f1", name: "Control Engineer", email: "e@x.test", roleLabel: "PCE" };
const manager: AppUser = { id: "00000000-0000-4000-8000-0000000000f2", name: "Project Manager", email: "m@x.test", roleLabel: "PM" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000f3", name: "Client", email: "c@x.test", roleLabel: "Client" };

let pg: PGlite;
let db: Database;
let gpp: string;

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, 'e'), ($2, 'm'), ($3, 'c')", [engineer.id, manager.id, client.id]);
  gpp = (await pg.query<{ id: string }>("select id from public.projects where code = 'SMP-GPP'")).rows[0]!.id;
  await pg.query(
    "insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER'), ($1, $3, 'PROJECT_MANAGER'), ($1, $4, 'CLIENT')",
    [gpp, engineer.id, manager.id, client.id],
  );
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("construction data on the SAMPLE project", () => {
  it("quantities with productivity metrics, linked to activities and WBS", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    expect(d.quantities.length).toBe(40);
    const q = d.quantities.find((x) => x.code === "A100-PIP-ERC-Q2")!;
    expect(q).toMatchObject({ uom: "WELD", activity: { activityId: "A100-PIP-ERC" } });
    expect(q.activity.wbsCode).toContain("A100");
    expect(q.metrics.cumulativeQuantity).toBeGreaterThan(0);
    expect(q.metrics.productivityFactor).toBeGreaterThan(0.8);
    const done = d.quantities.find((x) => x.activity.status === "COMPLETED")!;
    expect(done.metrics).toMatchObject({ percentComplete: 100, forecastNote: "COMPLETE" });
    expect(d.trend.length).toBeGreaterThan(20);
  });

  it("construction disciplines include painting, insulation and scaffolding (no activities yet)", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    expect(d.disciplineProgress.map((x) => x.label)).toEqual(["Civil", "Structural", "Piping", "Mechanical", "Electrical", "Instrument", "Painting", "Insulation", "Scaffolding"]);
    expect(d.disciplineProgress.find((x) => x.label === "Painting")).toMatchObject({ percent: null, items: 0 });
    expect(d.disciplineProgress.find((x) => x.label === "Civil")!.percent).toBe(100);
    expect(d.missingStandardDisciplines).toEqual([]);
  });

  it("workfront, manpower, constraints and recovery tracking", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    expect(d.workfront.length).toBeGreaterThan(5);
    expect(d.workfront.every((w) => w.activity.status !== "COMPLETED")).toBe(true);
    expect(d.workfront.some((w) => w.readiness.status === "NOT_READY")).toBe(true);
    expect(d.manpower.latestDate).toBe("2026-11-27");
    expect(d.manpower.totals!.actual).toBe(d.manpower.byDiscipline.reduce((s, x) => s + x.actual, 0));
    expect(d.manpower.byContractor.length).toBeGreaterThan(1);
    expect(d.constraints.length).toBe(16);
    expect(d.constraints.some((c) => c.impacted.length > 1)).toBe(true);
    expect(d.constraints.filter((c) => c.timing.open).every((c) => c.scheduleCriticality !== undefined)).toBe(true);
    expect(d.recovery.map((r) => r.status).sort()).toEqual(["APPROVED", "COMPLETED", "IN_PROGRESS", "PROPOSED"]);
    expect(d.recovery.every((r) => r.tracking.plannedRecoveryDays > 0)).toBe(true);
  });
});

describe("data entry and permissions", () => {
  it("quantity item and daily progress (validated, linked to an activity)", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const activity = d.activities.find((a) => a.activityId === "A500-ELE-CBL")!;
    const id = await saveQuantity(db, engineer, gpp, { activityId: activity.id, code: "A500-ELE-CBL-Q9", description: "Cable termination", uom: "NOS", plannedQuantity: 400, normManhoursPerUnit: 1.5 });
    await recordQuantityProgress(db, engineer, gpp, { quantityId: id, reportDate: "2026-11-26", quantity: 25, manhours: 30 });
    await recordQuantityProgress(db, engineer, gpp, { quantityId: id, reportDate: "2026-11-26", quantity: 30, manhours: 40 }); // same day: replaces
    const q = (await getConstructionData(db, engineer, gpp)).quantities.find((x) => x.id === id)!;
    expect(q.metrics).toMatchObject({ cumulativeQuantity: 30, remainingQuantity: 370, actualManhours: 40 });
    await expect(recordQuantityProgress(db, engineer, gpp, { quantityId: id, reportDate: "2026-12-01", quantity: 5 })).rejects.toThrow(/after the project data date/);
    await expect(recordQuantityProgress(db, engineer, gpp, { quantityId: id, reportDate: "2026-11-25", quantity: 600 })).rejects.toThrow(/150 %/);
    await expect(saveQuantity(db, engineer, gpp, { activityId: activity.id, code: "X", description: "x", uom: "KG", plannedQuantity: 1 })).rejects.toThrow(/Unit/);
    await expect(saveQuantity(db, client, gpp, { activityId: activity.id, code: "C-1", description: "x", uom: "NOS", plannedQuantity: 1 })).rejects.toThrow(/row-level security/);
  });

  it("workfront check: READY needs a ready date; readiness follows the checks", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const row = d.workfront.find((w) => w.readiness.status === "NOT_READY")!;
    await expect(saveWorkfrontCheck(db, engineer, gpp, { activityId: row.activity.id, condition: row.readiness.blocking[0], status: "READY" })).rejects.toThrow(/Ready date/);
    for (const condition of row.readiness.blocking) {
      await saveWorkfrontCheck(db, engineer, gpp, { activityId: row.activity.id, condition, status: "READY", readyDate: "2026-11-27", responsible: "Site" });
    }
    const after = (await getConstructionData(db, engineer, gpp)).workfront.find((w) => w.activity.id === row.activity.id)!;
    expect(after.readiness.status).toBe("READY");
  });

  it("manpower entry updates the existing record (no duplicate) and gives the shortage", async () => {
    const before = await getConstructionData(db, engineer, gpp);
    const e = before.manpower.entries.find((x) => x.date === "2026-11-27" && x.actual !== null)!;
    await saveManpower(db, engineer, gpp, { reportDate: e.date, disciplineId: e.disciplineId, areaId: e.areaId, contractorId: e.contractorId, planned: e.planned, actual: 1, required: e.planned + 5, overtimeHours: 12 });
    const after = await getConstructionData(db, engineer, gpp);
    expect(after.manpower.entries.length).toBe(before.manpower.entries.length);
    const updated = after.manpower.entries.find((x) => x.id === e.id)!;
    expect(updated).toMatchObject({ actual: 1, required: e.planned + 5, overtimeHours: 12 });
    expect(after.manpower.totals!.shortage).toBeGreaterThanOrEqual(e.planned + 4);
    await expect(saveManpower(db, engineer, gpp, { reportDate: "2026-12-04", disciplineId: e.disciplineId, planned: 5, actual: 5 })).rejects.toThrow(/after the project data date/);
  });

  it("constraint with several impacted activities; closing needs the actual clearance date", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const acts = d.activities.filter((a) => a.status !== "COMPLETED").slice(0, 3).map((a) => a.id);
    const base = { code: "CON-T1", title: "Late vendor drawings for compressors", category: "VENDOR_DATA", priority: "HIGH", disciplineId: d.disciplines[0]!.id, responsible: "Vendor", identifiedDate: "2026-11-01", requiredDate: "2026-12-15", targetClearanceDate: "2026-12-20", impactedActivityIds: acts };
    const id = await saveConstraint(db, engineer, gpp, { ...base, status: "OPEN" });
    let c = (await getConstructionData(db, engineer, gpp)).constraints.find((x) => x.id === id)!;
    expect(c.impacted.length).toBe(3);
    expect(c.timing.targetLate).toBe(true);
    expect(c.scheduleCriticality).not.toBe("UNKNOWN");
    await expect(saveConstraint(db, engineer, gpp, { ...base, id, status: "CLOSED" })).rejects.toThrow(/Actual clearance date/);
    await saveConstraint(db, engineer, gpp, { ...base, id, status: "CLOSED", actualClearanceDate: "2026-11-20", impactedActivityIds: acts.slice(0, 1) });
    c = (await getConstructionData(db, engineer, gpp)).constraints.find((x) => x.id === id)!;
    expect(c).toMatchObject({ status: "CLOSED", actualClearanceDate: "2026-11-20" });
    expect(c.impacted.length).toBe(1);
  });

  it("recovery action: proposed by the engineer, approved only by the Project Manager", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const act = d.activities.find((a) => a.status !== "COMPLETED" && a.finish)!;
    const id = await saveRecoveryAction(db, engineer, gpp, { code: "RCV-T1", activityId: act.id, action: "Night shift for cable pulling", originalFinish: act.finish, revisedFinish: "2027-01-15", requiredManpower: 10, responsible: "E&I Subcontractor", status: "PROPOSED" });
    await expect(saveRecoveryAction(db, engineer, gpp, { id, code: "RCV-T1", activityId: act.id, action: "x", originalFinish: act.finish, revisedFinish: "2027-01-15", responsible: "E&I", status: "IN_PROGRESS" })).rejects.toThrow(/approved before/);
    await expect(approveRecoveryAction(db, engineer, gpp, id)).rejects.toThrow(/Project Manager/);
    await approveRecoveryAction(db, manager, gpp, id);
    const r = (await getConstructionData(db, engineer, gpp)).recovery.find((x) => x.id === id)!;
    expect(r).toMatchObject({ status: "APPROVED", approvedByName: "Project Manager" });
    await expect(saveRecoveryAction(db, engineer, gpp, { code: "RCV-T2", action: "x", originalFinish: "2027-01-01", revisedFinish: "2026-12-20", responsible: "x", status: "PROPOSED" })).rejects.toThrow(/activity or a WBS/);
  });

  it("standard construction disciplines can be added to a project", async () => {
    // Projects are created by Super Admins.
    await pg.query("update public.user_profiles set is_super_admin = true where id = $1", [manager.id]);
    const lsp = (await createProject(db, manager, { code: "LSP-T", name: "LSP", startDate: "2026-01-01", plannedFinishDate: "2026-12-31" })).id;
    expect(await addStandardDisciplines(db, manager, lsp)).toBe(9);
    expect(await addStandardDisciplines(db, manager, lsp)).toBe(0);
    await pg.query("update public.user_profiles set is_super_admin = false where id = $1", [manager.id]);
  });
});
