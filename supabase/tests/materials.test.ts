import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { materialMetrics, movementError, type MaterialMovement } from "@/lib/domain/materials/material-readiness";
import { getConstructionData } from "@/lib/services/construction/construction-service";
import { deleteMaterialItem, recordMaterialMovement, saveMaterialItem } from "@/lib/services/materials/material-mutations";
import { buildSeedPlan } from "@/lib/seed/build-seed";
import { createTestDb } from "./helpers/harness";

const engineer: AppUser = { id: "00000000-0000-4000-8000-0000000000e1", name: "Control Engineer", email: "e@x.test", roleLabel: "Planner" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000e3", name: "Client", email: "c@x.test", roleLabel: "Client" };

let pg: PGlite;
let db: Database;
let gpp: string;
let dataDate: string;

beforeAll(async () => {
  pg = await createTestDb({ seed: true });
  db = pg as unknown as Database;
  await pg.query("insert into auth.users (id, email) values ($1, 'e'), ($2, 'c')", [engineer.id, client.id]);
  const p = (await pg.query<{ id: string; d: string }>("select id, current_data_date::text d from public.projects where code = 'SMP-GPP'")).rows[0]!;
  gpp = p.id;
  dataDate = p.d;
  await pg.query("insert into public.project_members (project_id, user_id, role) values ($1, $2, 'PROJECT_PLANNER'), ($1, $3, 'CLIENT')", [gpp, engineer.id, client.id]);
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("SAMPLE material data", () => {
  it("every SAMPLE movement respects the rules of the application (replayed one by one)", () => {
    for (const step of buildSeedPlan().steps) {
      if (step.kind !== "insert" || step.table !== "material_transactions") continue;
      const items = new Map<string, MaterialMovement[]>();
      for (const row of step.rows) {
        const list = items.get(row.material_id) ?? [];
        const next: MaterialMovement = { id: row.id, kind: row.kind, date: row.transaction_date, quantity: row.quantity, reversesId: row.reverses_id };
        expect(movementError({ requiredQuantity: 1e9, movements: list }, next, "2099-12-31"), row.id).toBeNull();
        list.push(next);
        items.set(row.material_id, list);
      }
    }
  });

  it("the register shows every status, readiness curve and the MATERIAL suggestion on workfront rows", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const m = d.materials;
    expect(m.items.length).toBeGreaterThan(20);
    expect(m.statusCounts.READY).toBeGreaterThan(0);
    expect(m.statusCounts.LATE + m.statusCounts.AT_RISK).toBeGreaterThan(0);
    expect(m.statusCounts.PARTIAL + m.statusCounts.ON_ORDER).toBeGreaterThan(0);
    // Every movement is dated on or before the data date; metrics equal a recomputation.
    for (const item of m.items) {
      expect(item.movements.every((x) => x.date <= dataDate)).toBe(true);
      const again = materialMetrics({ requiredQuantity: item.requiredQuantity, needDate: item.needDate, eta: item.eta, movements: item.movements }, dataDate);
      expect(item.metrics).toEqual(again);
      if (item.needDateEntered) expect(item.needDate).toBe(item.needDateEntered);
      else if (item.activity.status === "NOT_STARTED") expect(item.needDate).toBe(item.activity.start);
      else expect(item.needDate! <= dataDate).toBe(true); // actual start
    }
    expect(m.items.some((i) => i.movements.some((x) => x.reversesId) && i.movements.some((x) => x.reversed))).toBe(true);
    expect(m.curve.some((p) => p.date === dataDate)).toBe(true);
    const withMaterial = d.workfront.filter((w) => w.material);
    expect(withMaterial.length).toBeGreaterThan(0);
    for (const w of withMaterial) {
      const own = m.items.filter((i) => i.activity.id === w.activity.id);
      expect(w.material!.items).toBe(own.length);
      expect(w.material!.suggestion).toBe(own.every((i) => i.metrics.status === "READY") ? "READY" : "NOT_READY");
    }
  });
});

describe("material writes", () => {
  let itemId: string;
  let activityId: string;

  it("creates an item; the need date defaults to the activity start", async () => {
    const d = await getConstructionData(db, engineer, gpp);
    const act = d.activities.find((a) => a.status === "NOT_STARTED" && a.start && a.start > dataDate)!;
    activityId = act.id;
    itemId = await saveMaterialItem(db, engineer, gpp, { activityId, code: "TEST-MAT-1", description: "Test valves", category: "VALVE", uom: "NOS", requiredQuantity: 10, eta: act.start });
    const item = (await getConstructionData(db, engineer, gpp)).materials.items.find((i) => i.id === itemId)!;
    expect(item).toMatchObject({ needDate: act.start, needDateEntered: null, metrics: { status: "ON_ORDER", received: 0 } });
  });

  it("records receipts and issues; refuses dates after the data date, over-issue and over-receipt", async () => {
    await recordMaterialMovement(db, engineer, gpp, { materialId: itemId, kind: "RECEIPT", date: dataDate, quantity: 6, reference: "MRR-T1" });
    await expect(recordMaterialMovement(db, engineer, gpp, { materialId: itemId, kind: "RECEIPT", date: "2099-01-01", quantity: 1 })).rejects.toThrow(/after the project data date/);
    await expect(recordMaterialMovement(db, engineer, gpp, { materialId: itemId, kind: "ISSUE", date: dataDate, quantity: 7 })).rejects.toThrow(/inconsistent/);
    await expect(recordMaterialMovement(db, engineer, gpp, { materialId: itemId, kind: "RECEIPT", date: dataDate, quantity: 10 })).rejects.toThrow(/150 %/);
    await recordMaterialMovement(db, engineer, gpp, { materialId: itemId, kind: "ISSUE", date: dataDate, quantity: 2 });
    const item = (await getConstructionData(db, engineer, gpp)).materials.items.find((i) => i.id === itemId)!;
    expect(item.metrics).toMatchObject({ received: 6, issued: 2, inStore: 4, shortage: 4, status: "PARTIAL" });
  });

  it("a wrong entry is reversed, never edited or deleted; the item can no longer be deleted", async () => {
    const receipt = (await pg.query<{ id: string }>("select id from public.material_transactions where material_id = $1 and kind = 'RECEIPT'", [itemId])).rows[0]!.id;
    // Reversing the receipt would leave more issued than received.
    await expect(recordMaterialMovement(db, engineer, gpp, { materialId: itemId, reversesId: receipt, date: dataDate })).rejects.toThrow(/inconsistent/);
    const issue = (await pg.query<{ id: string }>("select id from public.material_transactions where material_id = $1 and kind = 'ISSUE'", [itemId])).rows[0]!.id;
    await recordMaterialMovement(db, engineer, gpp, { materialId: itemId, reversesId: issue, date: dataDate, remarks: "Wrong MIV" });
    await expect(recordMaterialMovement(db, engineer, gpp, { materialId: itemId, reversesId: issue, date: dataDate })).rejects.toThrow(/already been reversed/);
    const item = (await getConstructionData(db, engineer, gpp)).materials.items.find((i) => i.id === itemId)!;
    expect(item.metrics).toMatchObject({ received: 6, issued: 0, inStore: 6 });
    expect(item.movements.find((x) => x.id === issue)!.reversed).toBe(true);
    // History tables are append-only, even for the table owner.
    await expect(pg.query("update public.material_transactions set quantity = 1 where id = $1", [issue])).rejects.toThrow(/HISTORY_IMMUTABLE/);
    await expect(pg.query("delete from public.material_transactions where id = $1", [issue])).rejects.toThrow(/HISTORY_IMMUTABLE/);
    // A reversal must match the original (checked by the database too).
    await expect(
      pg.query("insert into public.material_transactions (project_id, material_id, kind, transaction_date, quantity, reverses_id) values ($1, $2, 'RECEIPT', $3, 1, $4)", [gpp, itemId, dataDate, receipt]),
    ).rejects.toThrow(/INVALID_REVERSAL/);
    await expect(deleteMaterialItem(db, engineer, gpp, itemId)).rejects.toThrow(/cannot be deleted/);
  });

  it("the required quantity cannot drop below received ÷ 1.5", async () => {
    const base = { id: itemId, activityId, code: "TEST-MAT-1", description: "Test valves", category: "VALVE", uom: "NOS" };
    await expect(saveMaterialItem(db, engineer, gpp, { ...base, requiredQuantity: 3 })).rejects.toThrow(/cannot be lower than 4/);
    await saveMaterialItem(db, engineer, gpp, { ...base, requiredQuantity: 6, needDate: dataDate });
    const item = (await getConstructionData(db, engineer, gpp)).materials.items.find((i) => i.id === itemId)!;
    expect(item).toMatchObject({ needDateEntered: dataDate, metrics: { status: "READY", readinessPercent: 100 } });
  });

  it("an item without movement can be deleted; a client can read but not write", async () => {
    const id = await saveMaterialItem(db, engineer, gpp, { activityId, code: "TEST-MAT-2", description: "Spare", category: "OTHER", uom: "LOT", requiredQuantity: 1 });
    await deleteMaterialItem(db, engineer, gpp, id);
    const seen = await getConstructionData(db, client, gpp);
    expect(seen.materials.items.length).toBeGreaterThan(20);
    await expect(saveMaterialItem(db, client, gpp, { activityId, code: "TEST-MAT-3", description: "x", category: "OTHER", uom: "LOT", requiredQuantity: 1 })).rejects.toThrow();
    await expect(recordMaterialMovement(db, client, gpp, { materialId: itemId, kind: "RECEIPT", date: dataDate, quantity: 1 })).rejects.toThrow(/not found/);
  });
});
