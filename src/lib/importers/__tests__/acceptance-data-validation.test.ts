/**
 * Phase 10 acceptance – DATA VALIDATION before anything is written: duplicate activities,
 * missing relationships, invalid dates, invalid percentages, inconsistent data date.
 * (Incorrect weights: supabase/tests/acceptance.test.ts; critical path: domain/cpm/cpm-oracle.test.ts.)
 */
import { describe, expect, it } from "vitest";
import { ACT_HEADERS, act, codes, d, PROG_HEADERS, rel, REL_HEADERS, runPlan, sheet, testState, WBS_HEADERS } from "./helpers";

const wbs = sheet("04_WBS", WBS_HEADERS, [["TST", "W", "Root", null, 1], ["TST", "W.1", "Area 1", "W", 2]]);
const file = (acts: unknown[][], rels: unknown[][] = [], extra: ReturnType<typeof sheet>[] = []) => ({
  sheets: [wbs, sheet("01_Activities", ACT_HEADERS, acts as never), sheet("02_Relationships", REL_HEADERS, rels as never), ...extra],
});
const ok = [act("A"), act("B"), act("C")];
const okRels = [rel("A", "B"), rel("B", "C")];

describe("acceptance: data validation (nothing is written when there is an ERROR)", () => {
  it("a clean file can be committed", () => {
    const r = runPlan(file(ok, okRels), "INITIAL_IMPORT");
    expect(codes(r.issues)).toEqual([]);
    expect(r.canCommit).toBe(true);
  });

  it("duplicate activities (also differing only by letter case) block the import", () => {
    const r = runPlan(file([...ok, act("A"), act("c")], okRels), "INITIAL_IMPORT");
    expect(codes(r.issues)).toContain("DUPLICATE_ACTIVITY_ID");
    expect(r.canCommit).toBe(false);
    const issue = r.issues.find((i) => i.code === "DUPLICATE_ACTIVITY_ID")!;
    expect(issue).toMatchObject({ sheet: "01_Activities", column: expect.any(String) });
    expect(issue.row).toBeGreaterThan(1);
  });

  it("relationships to unknown activities block; open starts / ends are reported", () => {
    const r = runPlan(file(ok, [...okRels, rel("C", "ZZZ")]), "INITIAL_IMPORT");
    expect(codes(r.issues)).toContain("UNKNOWN_RELATIONSHIP_ACTIVITY");
    const open = runPlan(file([...ok, act("D")], okRels), "INITIAL_IMPORT");
    expect(codes(open.issues)).toEqual([]);
    const warnings = codes(open.issues, "WARNING");
    expect(warnings).toEqual(expect.arrayContaining(["MISSING_PREDECESSOR", "MISSING_SUCCESSOR"]));
  });

  it("circular, duplicate and self relationships block the import", () => {
    expect(codes(runPlan(file(ok, [...okRels, rel("C", "A")]), "INITIAL_IMPORT").issues)).toContain("CIRCULAR_RELATIONSHIP");
    expect(codes(runPlan(file(ok, [...okRels, rel("A", "B")]), "INITIAL_IMPORT").issues)).toContain("DUPLICATE_RELATIONSHIP");
    expect(codes(runPlan(file(ok, [...okRels, rel("A", "A")]), "INITIAL_IMPORT").issues)).toContain("SELF_RELATIONSHIP");
  });

  it("invalid dates: start after finish, actual after the data date, actual finish before actual start", () => {
    const r = runPlan(file([act("A", { cs: "2026-11-10", cf: "2026-11-05" }), act("B", { status: "In Progress", as: "2026-12-20", pct: 10, rd: 3 }), act("C", { status: "Completed", as: "2026-11-10", af: "2026-11-05", pct: 100, rd: 0 })], okRels), "INITIAL_IMPORT");
    const errors = codes(r.issues);
    expect(errors).toContain("INVALID_ACTIVITY_DATES");
    expect(errors.some((c) => c === "ACTUAL_AFTER_DATA_DATE" || c === "INVALID_ACTUAL_DATES")).toBe(true);
    expect(r.canCommit).toBe(false);
  });

  it("invalid percentages outside 0–100 block the import", () => {
    const r = runPlan(file([act("A", { pct: 120, status: "In Progress", as: "2026-11-01", rd: 2 }), act("B", { pct: -5 }), act("C")], okRels), "INITIAL_IMPORT");
    expect(codes(r.issues).filter((c) => c === "INVALID_PERCENTAGE").length).toBe(2);
  });

  it("inconsistent data date: activity rows / progress after the selected data date, data date earlier than the project's", () => {
    const rowDate = runPlan(file([act("A", { dd: "2026-12-03" }), act("B"), act("C")], okRels), "INITIAL_IMPORT");
    expect(codes(rowDate.issues)).toContain("DATA_DATE_MISMATCH");
    const progress = sheet("03_Progress", PROG_HEADERS, [["TST", d("2026-12-17"), "W.1", "A", 50, d("2026-11-01"), null, 2]] as never);
    const future = runPlan(file([act("A", { status: "In Progress", as: "2026-11-01", pct: 50, rd: 2 }), act("B"), act("C")], okRels, [progress]), "INITIAL_IMPORT");
    expect(codes(future.issues)).toContain("DATA_DATE_MISMATCH");
    const state = testState();
    state.currentDataDate = "2026-12-17";
    const earlier = runPlan(file(ok, okRels), "INITIAL_IMPORT", state);
    expect(codes(earlier.issues, "WARNING")).toContain("DATA_DATE_EARLIER");
  });
});
