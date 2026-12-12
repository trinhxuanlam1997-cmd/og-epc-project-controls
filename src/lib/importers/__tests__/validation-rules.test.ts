import { describe, expect, it } from "vitest";
import type { ExistingActivity } from "../import-state";
import { ACT_HEADERS, act, codes, d, PROG_HEADERS, rel, REL_HEADERS, runPlan, sheet, testState, WBS_HEADERS } from "./helpers";

const wbs = sheet("04_WBS", WBS_HEADERS, [["TST", "W", "Root", null, 1], ["TST", "W.1", "Area 1", "W", 2]]);
const wb = (...sheets: ReturnType<typeof sheet>[]) => ({ sheets: [wbs, ...sheets] });
const activities = (...rows: ReturnType<typeof act>[]) => sheet("01_Activities", ACT_HEADERS, rows);
const relationships = (...rows: ReturnType<typeof rel>[]) => sheet("02_Relationships", REL_HEADERS, rows);

function existingActivity(id: string, o: Partial<ExistingActivity> = {}): ExistingActivity {
  return {
    id: `uuid-${id}`, activityId: id, wbsCode: "W.1", activityName: `Activity ${id}`, status: "NOT_STARTED", activityType: "TASK_DEPENDENT",
    calendar: "STD", originalDuration: 5, actualDuration: null, remainingDuration: 5, blStart: "2026-11-01", blFinish: "2026-11-06",
    currentStart: "2026-11-01", currentFinish: "2026-11-06", actualStart: null, actualFinish: null, earlyStart: null, earlyFinish: null,
    lateStart: null, lateFinish: null, totalFloat: null, freeFloat: null, physicalPct: 0, durationPct: 0, criticalFlag: false,
    responsibleContractor: null, areaCode: null, systemCode: null, hasProgressHistory: false, ...o,
  };
}

describe("activity rules (with Excel row and column)", () => {
  it("missing Activity ID", () => {
    const r = runPlan(wb(activities(act(""))), "INITIAL_IMPORT");
    const issue = r.issues.find((i) => i.code === "MISSING_ACTIVITY_ID")!;
    expect(issue).toMatchObject({ sheet: "01_Activities", row: 2, column: "C", field: "Activity ID", severity: "ERROR" });
    expect(r.canCommit).toBe(false);
  });

  it("duplicate Activity ID (also when only letter case differs)", () => {
    const r = runPlan(wb(activities(act("A-1"), act("B-1"), act("a-1"))), "INITIAL_IMPORT");
    const dup = r.issues.filter((i) => i.code === "DUPLICATE_ACTIVITY_ID");
    expect(dup.map((i) => i.row)).toEqual([2, 4]);
    expect(dup[0]!.message).toMatch(/2 times/);
  });

  it("invalid date format", () => {
    const rows = [act("A-1")];
    rows[0]![12] = "10/01/2026"; // Current Start, column M
    const r = runPlan(wb(activities(...rows)), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "INVALID_DATE_FORMAT")).toMatchObject({ row: 2, column: "M", field: "Current Start" });
  });

  it("BL Start after BL Finish", () => {
    const r = runPlan(wb(activities(act("A-1", { bls: "2026-11-10", blf: "2026-11-01" }))), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "INVALID_BASELINE_DATES")).toMatchObject({ row: 2, column: "K", severity: "ERROR" });
  });

  it("Actual Start after Actual Finish", () => {
    const r = runPlan(wb(activities(act("A-1", { status: "Completed", as: "2026-11-05", af: "2026-11-02", pct: 100, rd: 0 }))), "INITIAL_IMPORT");
    expect(codes(r.issues)).toContain("INVALID_ACTUAL_DATES");
  });

  it("Physical % outside 0–100", () => {
    const r = runPlan(wb(activities(act("A-1", { pct: 120 }), act("B-1", { pct: -1 }))), "INITIAL_IMPORT");
    expect(r.issues.filter((i) => i.code === "INVALID_PERCENTAGE").map((i) => [i.row, i.column])).toEqual([[2, "Q"], [3, "Q"]]);
  });

  it("negative Remaining Duration", () => {
    const r = runPlan(wb(activities(act("A-1", { rd: -3 }))), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "NEGATIVE_REMAINING_DURATION")).toMatchObject({ row: 2, column: "J" });
  });

  it("Actual Finish with a status that is not Completed", () => {
    const r = runPlan(wb(activities(act("A-1", { status: "In Progress", as: "2026-11-01", af: "2026-11-05" }))), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "STATUS_MISMATCH")?.message).toMatch(/Actual Finish 2026-11-05 but status is "In Progress"/);
  });

  it("other status / actual date contradictions", () => {
    const r = runPlan(
      wb(activities(act("A-1", { status: "Completed", rd: 0, pct: 100 }), act("B-1", { status: "In Progress" }), act("C-1", { status: "Not Started", as: "2026-11-01" }))),
      "INITIAL_IMPORT",
    );
    expect(r.issues.filter((i) => i.code === "STATUS_MISMATCH").map((i) => i.row)).toEqual([2, 3, 4]);
  });

  it("actual dates after the data date", () => {
    const r = runPlan(wb(activities(act("A-1", { status: "In Progress", as: "2026-12-20", rd: 3, pct: 10 }))), "INITIAL_IMPORT");
    expect(codes(r.issues)).toContain("ACTUAL_AFTER_DATA_DATE");
  });

  it("inconsistent Data Date", () => {
    const r = runPlan(wb(activities(act("A-1"), act("B-1", { dd: "2026-12-03" }))), "INITIAL_IMPORT");
    expect(r.issues.filter((i) => i.code === "DATA_DATE_MISMATCH").map((i) => [i.row, i.column])).toEqual([[3, "R"]]);
  });

  it("blank Data Date is reported, not silently filled", () => {
    const r = runPlan(wb(activities(act("A-1", { dd: null }))), "INITIAL_IMPORT");
    expect(codes(r.issues, "WARNING")).toContain("BLANK_DATA_DATE");
    expect(r.canCommit).toBe(true);
  });

  it("WBS that does not exist", () => {
    const r = runPlan(wb(activities(act("A-1", { wbs: "W.9" }))), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "MISSING_WBS")).toMatchObject({ column: "B", value: "W.9" });
  });

  it("Project ID of another project", () => {
    const r = runPlan(wb(activities(act("A-1", { project: "OTHER" }))), "INITIAL_IMPORT");
    expect(r.issues.find((i) => i.code === "PROJECT_ID_MISMATCH")).toMatchObject({ row: 2, column: "A" });
  });

  it("milestone with duration", () => {
    const r = runPlan(wb(activities(act("M-1", { type: "Finish Milestone", od: 2 }))), "INITIAL_IMPORT");
    expect(codes(r.issues)).toContain("MILESTONE_DURATION");
  });

  it("valid file has no errors", () => {
    const r = runPlan(wb(activities(act("A-1"), act("B-1")), relationships(rel("A-1", "B-1"))), "INITIAL_IMPORT");
    expect(codes(r.issues)).toEqual([]);
    expect(r.canCommit).toBe(true);
  });
});

describe("relationship rules", () => {
  const acts = activities(act("A-1"), act("B-1"), act("C-1"));

  it("each relationship row is one record; FS/SS/FF/SF and lags are kept", () => {
    const r = runPlan(wb(acts, relationships(rel("A-1", "B-1", "SS", 2), rel("A-1", "C-1", "FF", -1), rel("B-1", "C-1", "SF"))), "INITIAL_IMPORT");
    expect(r.plan.relationships.map((x) => `${x.key}:${x.type}:${x.lag}`)).toEqual(["A-1 → B-1:SS:2", "A-1 → C-1:FF:-1", "B-1 → C-1:SF:0"]);
  });

  it("duplicate relationship", () => {
    const r = runPlan(wb(acts, relationships(rel("A-1", "B-1"), rel("A-1", "B-1", "SS"))), "INITIAL_IMPORT");
    expect(r.issues.filter((i) => i.code === "DUPLICATE_RELATIONSHIP").map((i) => i.row)).toEqual([2, 3]);
  });

  it("relationship to an activity that does not exist", () => {
    const r = runPlan(wb(acts, relationships(rel("A-1", "Z-9"), rel("a-1", "B-1"))), "INITIAL_IMPORT");
    const unknown = r.issues.filter((i) => i.code === "UNKNOWN_RELATIONSHIP_ACTIVITY");
    expect(unknown.map((i) => [i.row, i.column])).toEqual([[2, "C"], [3, "B"]]);
    expect(unknown[1]!.message).toMatch(/did you mean "A-1"/);
  });

  it("self relationship and invalid type", () => {
    const r = runPlan(wb(acts, relationships(rel("A-1", "A-1"), rel("A-1", "B-1", "XX"))), "INITIAL_IMPORT");
    expect(codes(r.issues)).toEqual(expect.arrayContaining(["SELF_RELATIONSHIP", "INVALID_VALUE"]));
  });

  it("circular logic is reported on the rows that form the loop", () => {
    const r = runPlan(wb(acts, relationships(rel("A-1", "B-1"), rel("B-1", "C-1"), rel("C-1", "A-1"))), "INITIAL_IMPORT");
    expect(r.issues.filter((i) => i.code === "CIRCULAR_RELATIONSHIP").map((i) => i.row)).toEqual([2, 3, 4]);
  });

  it("loops through existing logic are found too", () => {
    const existing = testState();
    existing.wbs = [{ id: "w", code: "W", name: "Root", parentCode: null }, { id: "w1", code: "W.1", name: "A", parentCode: "W" }];
    existing.activities = [existingActivity("A-1"), existingActivity("B-1")];
    existing.relationships = [{ id: "r1", predecessor: "A-1", successor: "B-1", type: "FS", lag: 0, lagCalendar: null }];
    const r = runPlan({ sheets: [relationships(rel("B-1", "A-1"))] }, "UPDATE_SCHEDULE", existing);
    expect(codes(r.issues)).toContain("CIRCULAR_RELATIONSHIP");
  });
});

describe("progress sheet", () => {
  const existing = () => {
    const s = testState();
    s.wbs = [{ id: "w", code: "W", name: "Root", parentCode: null }, { id: "w1", code: "W.1", name: "A", parentCode: "W" }];
    s.activities = [existingActivity("A-1", { status: "IN_PROGRESS", actualStart: "2026-11-01", physicalPct: 40, remainingDuration: 3, hasProgressHistory: true }), existingActivity("B-1")];
    s.progress = [{ activityId: "A-1", dataDate: "2026-12-03", revision: 1, status: "IN_PROGRESS", physicalPct: 40, actualStart: "2026-11-01", actualFinish: null, remainingDuration: 3 }];
    s.currentDataDate = "2026-12-03";
    return s;
  };
  const progress = (...rows: unknown[][]) => sheet("03_Progress", PROG_HEADERS, rows as never);

  it("updates progress fields only and appends history", () => {
    const r = runPlan({ sheets: [progress(["TST", d("2026-12-10"), "W.1", "A-1", 60, d("2026-11-01"), null, 2], ["TST", d("2026-12-10"), "W.1", "B-1", 10, d("2026-12-08"), null, 4])] }, "PROGRESS_UPDATE", existing());
    expect(codes(r.issues)).toEqual([]);
    expect(r.plan.progress.map((p) => `${p.activityId}:${p.status}:${p.physicalPct}:rev${p.revision}`)).toEqual(["A-1:IN_PROGRESS:60:rev1", "B-1:IN_PROGRESS:10:rev1"]);
    const a1 = r.plan.activities.find((a) => a.activityId === "A-1")!;
    expect(a1.changes.map((c) => c.field).sort()).toEqual(["physicalPct", "remainingDuration"]);
    expect(r.summary.newActivities).toBe(0);
  });

  it("rejects unknown activities, later data dates and duplicates", () => {
    const r = runPlan(
      { sheets: [progress(["TST", d("2026-12-10"), "W.1", "X-1", 10], ["TST", d("2026-12-17"), "W.1", "A-1", 60], ["TST", d("2026-12-10"), "W.1", "B-1", 5], ["TST", d("2026-12-10"), "W.1", "B-1", 6])] },
      "PROGRESS_UPDATE",
      existing(),
    );
    expect(codes(r.issues).sort()).toEqual(["ACTIVITY_NOT_FOUND", "DATA_DATE_MISMATCH", "DUPLICATE_PROGRESS", "DUPLICATE_PROGRESS"]);
  });

  it("warns when progress decreases and keeps earlier periods as history", () => {
    const r = runPlan({ sheets: [progress(["TST", d("2026-12-10"), "W.1", "A-1", 30, d("2026-11-01"), null, 4])] }, "PROGRESS_UPDATE", existing());
    expect(codes(r.issues, "WARNING")).toContain("PROGRESS_DECREASE");
  });

  it("does not insert an identical record twice", () => {
    const r = runPlan({ sheets: [progress(["TST", d("2026-12-03"), "W.1", "A-1", 40, d("2026-11-01"), null, 3])] }, "PROGRESS_UPDATE", existing());
    expect(r.plan.progress).toEqual([]);
    expect(r.plan.rows[0]!.action).toBe("UNCHANGED");
  });

  it("Progress Update cannot create activities from the activities sheet", () => {
    const r = runPlan({ sheets: [activities(act("NEW-1"))] }, "PROGRESS_UPDATE", existing());
    expect(codes(r.issues)).toEqual(["ACTIVITY_NOT_FOUND"]);
  });
});

describe("modes and preview", () => {
  const existing = () => {
    const s = testState();
    s.wbs = [{ id: "w", code: "W", name: "Root", parentCode: null }, { id: "w1", code: "W.1", name: "A", parentCode: "W" }];
    s.activities = [existingActivity("A-1"), existingActivity("B-1"), existingActivity("OLD-1", { hasProgressHistory: true }), existingActivity("OLD-2")];
    s.relationships = [{ id: "r1", predecessor: "A-1", successor: "B-1", type: "FS", lag: 0, lagCalendar: null }, { id: "r2", predecessor: "OLD-1", successor: "OLD-2", type: "FS", lag: 0, lagCalendar: null }];
    return s;
  };

  it("lists new, updated and unchanged activities with old → new values", () => {
    const r = runPlan({ sheets: [activities(act("A-1"), act("B-1", { name: "Renamed", cf: "2026-11-09" }), act("C-1"))] }, "UPDATE_SCHEDULE", existing());
    expect(r.summary).toMatchObject({ newActivities: 1, updatedActivities: 1, unchangedActivities: 1 });
    const b = r.plan.activities.find((a) => a.activityId === "B-1")!;
    expect(b.changes).toEqual([
      { field: "activityName", label: "Activity Name", from: "Activity B-1", to: "Renamed" },
      { field: "currentFinish", label: "Current Finish", from: "2026-11-06", to: "2026-11-09" },
    ]);
  });

  it("never deletes activities missing from the file in Update mode", () => {
    const r = runPlan({ sheets: [activities(act("A-1"), act("B-1"))] }, "UPDATE_SCHEDULE", existing());
    expect(r.summary.activitiesNotInFile).toBe(2);
    expect(r.plan.deletions.every((x) => !x.deletable && !x.selected)).toBe(true);
  });

  it("Full Refresh deletes only explicitly selected activities without progress history", () => {
    const none = runPlan({ sheets: [activities(act("A-1"), act("B-1"))] }, "FULL_REFRESH", existing());
    expect(none.plan.deletions.filter((x) => x.selected)).toEqual([]);
    expect(none.plan.deletions.find((x) => x.key === "OLD-1")).toMatchObject({ deletable: false, reason: expect.stringMatching(/progress history/) });

    const chosen = runPlan({ sheets: [activities(act("A-1"), act("B-1"))] }, "FULL_REFRESH", existing(), { selectedDeletions: { activities: ["OLD-2"] } });
    expect(chosen.summary.deletedActivities).toBe(1);
    expect(chosen.canCommit).toBe(true);

    const forbidden = runPlan({ sheets: [activities(act("A-1"), act("B-1"))] }, "FULL_REFRESH", existing(), { selectedDeletions: { activities: ["OLD-1"] } });
    expect(codes(forbidden.issues)).toContain("INVALID_DELETION");
  });

  it("lists new, updated and missing relationships", () => {
    const r = runPlan({ sheets: [activities(act("A-1"), act("B-1"), act("OLD-1"), act("OLD-2")), relationships(rel("A-1", "B-1", "SS", 1), rel("B-1", "OLD-1"))] }, "FULL_REFRESH", existing());
    expect(r.summary).toMatchObject({ newRelationships: 1, updatedRelationships: 1, relationshipsNotInFile: 1, deletedRelationships: 0 });
  });

  it("Initial Import refuses a project that already has activities", () => {
    const r = runPlan({ sheets: [activities(act("A-1"))] }, "INITIAL_IMPORT", existing());
    expect(codes(r.issues)).toContain("PROJECT_NOT_EMPTY");
  });

  it("refuses a file that was already committed for the same target", () => {
    const s = existing();
    s.committedFiles = [{ hash: "abc", target: "CURRENT_SCHEDULE", batchId: "1234567890", fileName: "x.xlsx" }];
    const r = runPlan({ sheets: [activities(act("A-1"))] }, "UPDATE_SCHEDULE", s, { fileHash: "abc" });
    expect(codes(r.issues)).toContain("FILE_ALREADY_IMPORTED");
  });

  it("warns that BL dates differ from the active baseline without changing it", () => {
    const s = existing();
    s.activeBaseline = { name: "Approved Rev.0", locked: true, dates: new Map([["A-1", { start: "2026-10-01", finish: "2026-10-06" }]]) };
    const r = runPlan({ sheets: [activities(act("A-1"))] }, "UPDATE_SCHEDULE", s);
    expect(r.issues.find((i) => i.code === "BASELINE_DIFFERS")?.message).toMatch(/baseline itself is not changed/);
  });
});

describe("project root WBS in the file", () => {
  it("a WBS row with the project code becomes the root (no second element with the same code)", () => {
    const file = { sheets: [sheet("04_WBS", WBS_HEADERS, [["TST", "TST", "Whole project", null, 1], ["TST", "TST.A", "Area A", "TST", 2]])] };
    const r = runPlan(file, "INITIAL_IMPORT");
    expect(codes(r.issues).filter((c) => c !== "MISSING_SHEET")).toEqual([]); // activities sheet not part of this case
    expect(r.plan.rootWbs).toMatchObject({ code: "TST", name: "Whole project", create: true, fromFile: true });
    expect(r.plan.wbs.map((w) => w.code)).toEqual(["TST.A"]);
    expect(codes(r.issues, "WARNING")).not.toContain("ROOT_WBS_CREATED");
  });

  it("the root cannot have a parent; an existing root keeps its name", () => {
    const withParent = runPlan({ sheets: [sheet("04_WBS", WBS_HEADERS, [["TST", "TST.A", "Area A", null, 1], ["TST", "TST", "Root", "TST.A", 2]])] }, "INITIAL_IMPORT");
    expect(codes(withParent.issues)).toContain("ROOT_WBS_PARENT");
    const state = testState();
    state.wbs = [{ id: "w-root", code: "TST", name: "Test Project", parentCode: null } as (typeof state.wbs)[number]];
    const renamed = runPlan({ sheets: [sheet("04_WBS", WBS_HEADERS, [["TST", "TST", "Other name", null, 1]])] }, "UPDATE_SCHEDULE", state);
    expect(codes(renamed.issues).filter((c) => c !== "MISSING_SHEET")).toEqual([]);
    expect(codes(renamed.issues, "WARNING")).toContain("ROOT_WBS_NAME_KEPT");
    expect(renamed.plan.wbs).toEqual([]);
  });
});
