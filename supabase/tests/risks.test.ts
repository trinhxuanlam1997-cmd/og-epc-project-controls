import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppUser, Database } from "@/lib/db/types";
import { assessmentAt } from "@/lib/domain/risks/risk-register";
import { deleteRiskAction, saveRisk, saveRiskAction } from "@/lib/services/risks/risk-mutations";
import { getRiskRegister } from "@/lib/services/risks/risk-service";
import { createTestDb } from "./helpers/harness";

const engineer: AppUser = { id: "00000000-0000-4000-8000-0000000000f1", name: "Control Engineer", email: "e@x.test", roleLabel: "Planner" };
const client: AppUser = { id: "00000000-0000-4000-8000-0000000000f3", name: "Client", email: "c@x.test", roleLabel: "Client" };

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

describe("SAMPLE risk register", () => {
  it("the review history replays to the current register values; matrix, trend and actions are built", async () => {
    const d = await getRiskRegister(db, engineer, gpp);
    expect(d.asOf).toBe(dataDate);
    expect(d.risks.length).toBeGreaterThan(5);
    for (const r of d.risks) {
      expect(r.reviews.length, r.code).toBeGreaterThan(0);
      const last = assessmentAt(r.reviews, "2099-12-31")!;
      expect({ p: last.probability, i: last.impact, s: last.status }).toEqual({ p: r.current.probability, i: r.current.impact, s: r.current.status });
      expect(r.reviews.every((v) => v.reviewDate >= r.identifiedDate && v.reviewDate <= dataDate)).toBe(true);
    }
    const active = d.risks.filter((r) => r.atDate && (r.atDate.status === "OPEN" || r.atDate.status === "MITIGATING")).length;
    expect(d.matrix.flat().reduce((a, b) => a + b, 0)).toBe(active);
    expect(d.trend.at(-1)?.date).toBe(dataDate);
    expect(d.trend.length).toBeGreaterThan(2);
    expect(d.risks.some((r) => r.scoreChange !== null && r.scoreChange !== 0)).toBe(true);
    expect(d.risks.flatMap((r) => r.actions).some((a) => a.timing === "OVERDUE")).toBe(true);
    // Active SAMPLE risks threaten work still to do: their activity is not completed (schedule link known).
    for (const r of d.risks.filter((x) => x.current.status === "OPEN" || x.current.status === "MITIGATING")) {
      expect(r.activity?.status, r.code).not.toBe("COMPLETED");
      expect(r.scheduleCriticality, r.code).not.toBe("UNKNOWN");
    }
  });

  it("an earlier date shows the assessment of that date (history), not the current values", async () => {
    const d = await getRiskRegister(db, engineer, gpp);
    const changed = d.risks.find((r) => r.reviews.length > 1 && r.reviews[0]!.probability !== r.current.probability)!;
    const early = await getRiskRegister(db, engineer, gpp, { asOf: changed.reviews[0]!.reviewDate });
    const r = early.risks.find((x) => x.id === changed.id)!;
    expect(r.atDate!.probability).toBe(changed.reviews[0]!.probability);
    // A date after the data date falls back to the data date.
    expect((await getRiskRegister(db, engineer, gpp, { asOf: "2099-01-01" })).asOf).toBe(dataDate);
  });
});

describe("risk writes", () => {
  let riskId: string;
  const base = () => ({ code: "TEST-RSK-1", title: "Test risk", probability: 3, impact: 4, status: "OPEN", identifiedDate: dataDate, scheduleImpactDays: 10 });

  it("creating a risk records its initial review; a change of assessment adds a review, other edits do not", async () => {
    riskId = await saveRisk(db, engineer, gpp, base());
    const count = async () => (await pg.query<{ n: number }>("select count(*)::int n from public.risk_reviews where risk_id = $1", [riskId])).rows[0]!.n;
    expect(await count()).toBe(1);
    await saveRisk(db, engineer, gpp, { ...base(), id: riskId, title: "Test risk (renamed)" });
    expect(await count()).toBe(1);
    await saveRisk(db, engineer, gpp, { ...base(), id: riskId, probability: 5, reviewNotes: "Supplier failed FAT" });
    expect(await count()).toBe(2);
    await saveRisk(db, engineer, gpp, { ...base(), id: riskId, probability: 5, recordReview: true });
    expect(await count()).toBe(3);
    const r = (await getRiskRegister(db, engineer, gpp)).risks.find((x) => x.id === riskId)!;
    expect(r.current).toMatchObject({ score: 20, rating: "EXTREME" });
    expect(r.reviews.map((v) => v.notes)).toEqual(["Initial assessment", "Supplier failed FAT", "Reviewed, no change"]);
    expect(r.reviews[0]!.reviewedByName).toBe("Control Engineer");
  });

  it("validates scale, dates and closure; reviews are append-only", async () => {
    await expect(saveRisk(db, engineer, gpp, { ...base(), code: "TEST-RSK-2", probability: 6 })).rejects.toThrow(/Probability/);
    await expect(saveRisk(db, engineer, gpp, { ...base(), code: "TEST-RSK-2", identifiedDate: "2099-01-01" })).rejects.toThrow(/after the project data date/);
    await expect(saveRisk(db, engineer, gpp, { ...base(), id: riskId, status: "CLOSED" })).rejects.toThrow(/closed date/);
    await expect(saveRisk(db, engineer, gpp, { ...base(), id: riskId, impact: 2, reviewDate: "2000-01-01" })).rejects.toThrow(/before the identified date/);
    const review = (await pg.query<{ id: string }>("select id from public.risk_reviews where risk_id = $1 limit 1", [riskId])).rows[0]!.id;
    await expect(pg.query("update public.risk_reviews set probability = 1 where id = $1", [review])).rejects.toThrow(/HISTORY_IMMUTABLE/);
    await expect(pg.query("delete from public.risk_reviews where id = $1", [review])).rejects.toThrow(/HISTORY_IMMUTABLE/);
    await saveRisk(db, engineer, gpp, { ...base(), id: riskId, probability: 5, status: "CLOSED", closedDate: dataDate });
    const r = (await getRiskRegister(db, engineer, gpp)).risks.find((x) => x.id === riskId)!;
    expect(r.reviews.at(-1)).toMatchObject({ status: "CLOSED", reviewDate: dataDate });
  });

  it("mitigation actions: completion date rules, overdue timing, delete only while open", async () => {
    await expect(saveRiskAction(db, engineer, gpp, { riskId, action: "x", owner: "o", dueDate: dataDate, status: "DONE" })).rejects.toThrow(/completion date/);
    const id = await saveRiskAction(db, engineer, gpp, { riskId, action: "Expedite FAT", owner: "Procurement", dueDate: "2000-01-31" });
    let a = (await getRiskRegister(db, engineer, gpp)).risks.find((x) => x.id === riskId)!.actions.find((x) => x.id === id)!;
    expect(a.timing).toBe("OVERDUE");
    await saveRiskAction(db, engineer, gpp, { id, riskId, action: "Expedite FAT", owner: "Procurement", dueDate: "2000-01-31", status: "DONE", completedDate: dataDate });
    a = (await getRiskRegister(db, engineer, gpp)).risks.find((x) => x.id === riskId)!.actions.find((x) => x.id === id)!;
    expect(a.timing).toBe("DONE");
    await expect(deleteRiskAction(db, engineer, gpp, id)).rejects.toThrow(/Only an open action/);
    const open = await saveRiskAction(db, engineer, gpp, { riskId, action: "Typo", owner: "o", dueDate: dataDate });
    await deleteRiskAction(db, engineer, gpp, open);
    // The database enforces the completion rule too.
    await expect(pg.query("update public.risk_actions set completed_date = null where id = $1", [id])).rejects.toThrow();
  });

  it("a client can read the register but not write", async () => {
    expect((await getRiskRegister(db, client, gpp)).risks.length).toBeGreaterThan(5);
    await expect(saveRisk(db, client, gpp, { ...base(), code: "TEST-RSK-9" })).rejects.toThrow();
    await expect(saveRisk(db, client, gpp, { ...base(), id: riskId, probability: 1, status: "CLOSED", closedDate: dataDate })).rejects.toThrow();
    await expect(saveRiskAction(db, client, gpp, { riskId, action: "x", owner: "o", dueDate: dataDate })).rejects.toThrow();
  });
});
