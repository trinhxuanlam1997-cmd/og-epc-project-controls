import { describe, expect, it } from "vitest";
import {
  findCycles,
  validateSchedule,
  validateWbs,
  type ActivityInput,
  type IntegrityIssue,
  type RelationshipInput,
  type ScheduleInput,
  type WbsInput,
} from "./schedule-integrity";
import { INTEGRITY_RULES } from "./integrity-rules";

const wbs: WbsInput[] = [
  { code: "P", parentCode: null, name: "Project" },
  { code: "P.C", parentCode: "P", name: "Construction" },
];

function act(activityId: string, overrides: Partial<ActivityInput> = {}): ActivityInput {
  return {
    activityId,
    wbsCode: "P.C",
    activityType: "TASK_DEPENDENT",
    status: "NOT_STARTED",
    originalDuration: 10,
    currentStart: "2026-01-05",
    currentFinish: "2026-01-15",
    physicalPercentComplete: 0,
    ...overrides,
  };
}

const rel = (predecessorId: string, successorId: string, type = "FS"): RelationshipInput => ({ predecessorId, successorId, type, lag: 0 });

/** A clean chain: START (start milestone) → A → B → FINISH (finish milestone). */
function cleanSchedule(): ScheduleInput {
  return {
    wbs,
    activities: [
      act("START", { activityType: "START_MILESTONE", originalDuration: 0 }),
      act("A"),
      act("B"),
      act("FINISH", { activityType: "FINISH_MILESTONE", originalDuration: 0 }),
    ],
    relationships: [rel("START", "A"), rel("A", "B"), rel("B", "FINISH")],
    dataDate: "2026-01-10",
  };
}

const rules = (issues: IntegrityIssue[]) => issues.map((i) => i.rule);

describe("validateSchedule – clean data", () => {
  it("reports no issues for a consistent schedule", () => {
    const report = validateSchedule(cleanSchedule());
    expect(report.issues).toEqual([]);
    expect(report.isValid).toBe(true);
  });

  it("every rule in the catalogue has a severity and DB enforcement note", () => {
    for (const rule of Object.values(INTEGRITY_RULES)) {
      expect(["ERROR", "WARNING"]).toContain(rule.severity);
      expect(rule.databaseEnforcement.length).toBeGreaterThan(5);
    }
  });
});

describe("DUPLICATE_ACTIVITY_ID", () => {
  it("detects exact and case/space-insensitive duplicates with row numbers", () => {
    const s = cleanSchedule();
    s.activities = [...s.activities, act("A"), act(" b ")];
    const report = validateSchedule(s);
    const dups = report.issues.filter((i) => i.rule === "DUPLICATE_ACTIVITY_ID");
    expect(dups).toHaveLength(2);
    expect(dups[0]).toMatchObject({ row: 5, reference: "A", field: "activityId" });
    expect(dups[1]!.message).toMatch(/case\/space-insensitive/);
    expect(report.isValid).toBe(false);
  });
});

describe("MISSING_WBS", () => {
  it("flags activities without WBS or with an unknown WBS", () => {
    const s = cleanSchedule();
    s.activities = s.activities.map((a) => (a.activityId === "A" ? { ...a, wbsCode: null } : a.activityId === "B" ? { ...a, wbsCode: "X" } : a));
    const missing = validateSchedule(s).issues.filter((i) => i.rule === "MISSING_WBS");
    expect(missing.map((i) => i.reference)).toEqual(["A", "B"]);
  });

  it("flags WBS nodes whose parent does not exist, duplicate codes and cycles", () => {
    const issues = validateWbs([
      { code: "P", parentCode: null, name: "Root" },
      { code: "X", parentCode: "NOPE", name: "Orphan" },
      { code: "P", parentCode: null, name: "Dup" },
      { code: "L1", parentCode: "L2", name: "Loop 1" },
      { code: "L2", parentCode: "L1", name: "Loop 2" },
    ]);
    expect(rules(issues).sort()).toEqual(["CIRCULAR_WBS", "CIRCULAR_WBS", "DUPLICATE_WBS_CODE", "MISSING_WBS"]);
  });
});

describe("MISSING_PREDECESSOR / MISSING_SUCCESSOR", () => {
  it("warns about open starts and open ends but exempts milestones", () => {
    const s = cleanSchedule();
    s.activities = [...s.activities, act("LOOSE")];
    const report = validateSchedule(s);
    expect(report.issues.map((i) => `${i.rule}:${i.reference}`)).toEqual([
      "MISSING_PREDECESSOR:LOOSE",
      "MISSING_SUCCESSOR:LOOSE",
    ]);
    expect(report.issues.every((i) => i.severity === "WARNING")).toBe(true);
    expect(report.isValid).toBe(true); // warnings do not block
  });

  it("allows several predecessors and successors per activity", () => {
    const s = cleanSchedule();
    s.activities = [...s.activities, act("C")];
    s.relationships = [...s.relationships, rel("START", "C", "SS"), rel("C", "B", "FF"), rel("C", "FINISH")];
    expect(validateSchedule(s).issues).toEqual([]);
  });
});

describe("relationship rules", () => {
  it("rejects unknown activities, self links and invalid types", () => {
    const s = cleanSchedule();
    s.relationships = [...s.relationships, rel("A", "GHOST"), rel("A", "A"), rel("START", "B", "XX")];
    const r = rules(validateSchedule(s).issues);
    expect(r).toContain("UNKNOWN_RELATIONSHIP_ACTIVITY");
    expect(r).toContain("SELF_RELATIONSHIP");
    expect(r).toContain("INVALID_RELATIONSHIP_TYPE");
  });

  it("rejects duplicate relationships between the same pair, regardless of type", () => {
    const s = cleanSchedule();
    s.relationships = [...s.relationships, rel("A", "B", "SS")];
    const dup = validateSchedule(s).issues.filter((i) => i.rule === "DUPLICATE_RELATIONSHIP");
    expect(dup).toHaveLength(1);
    expect(dup[0]).toMatchObject({ row: 4, reference: "A → B" });
  });

  it("detects circular logic and names the activities in the loop", () => {
    const s = cleanSchedule();
    s.activities = [...s.activities, act("C")];
    s.relationships = [...s.relationships, rel("B", "C"), rel("C", "A")];
    const cycles = validateSchedule(s).issues.filter((i) => i.rule === "CIRCULAR_RELATIONSHIP");
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.reference).toBe("A → B → C");
  });
});

describe("findCycles", () => {
  it("finds every strongly connected component with more than one node", () => {
    const edges = new Map<string, string[]>([
      ["1", ["2"]],
      ["2", ["3"]],
      ["3", ["1", "4"]],
      ["4", ["5"]],
      ["5", ["4"]],
      ["6", ["1"]],
    ]);
    expect(findCycles(["1", "2", "3", "4", "5", "6"], edges)).toEqual([
      ["4", "5"],
      ["1", "2", "3"],
    ]);
  });

  it("handles long chains without recursion limits", () => {
    const n = 20_000;
    const nodes = Array.from({ length: n }, (_, i) => String(i));
    const edges = new Map(nodes.slice(0, -1).map((id, i) => [id, [String(i + 1)]]));
    expect(findCycles(nodes, edges)).toEqual([]);
    edges.set(String(n - 1), ["0"]);
    expect(findCycles(nodes, edges)[0]).toHaveLength(n);
  });
});

describe("INVALID_ACTIVITY_DATES", () => {
  const check = (overrides: Partial<ActivityInput>) => {
    const s = cleanSchedule();
    s.activities = s.activities.map((a) => (a.activityId === "A" ? { ...a, ...overrides } : a));
    return validateSchedule(s).issues.filter((i) => i.rule === "INVALID_ACTIVITY_DATES");
  };

  it("rejects finish before start for every date pair", () => {
    expect(check({ currentStart: "2026-01-10", currentFinish: "2026-01-01" })[0]?.field).toBe("currentFinish");
    expect(check({ baselineStart: "2026-01-10", baselineFinish: "2026-01-01" })[0]?.field).toBe("baselineFinish");
    expect(check({ lateStart: "2026-01-10", lateFinish: "2026-01-01" })[0]?.field).toBe("lateFinish");
  });

  it("rejects unparseable dates", () => {
    expect(check({ currentStart: "2026-02-30" })[0]?.message).toMatch(/not a valid date/);
  });

  it("rejects actual finish without actual start and actuals after the data date", () => {
    expect(check({ status: "COMPLETED", actualFinish: "2026-01-08" }).map((i) => i.field)).toContain("actualStart");
    expect(check({ status: "IN_PROGRESS", actualStart: "2026-01-11" })[0]?.message).toMatch(/after the data date/);
  });

  it("rejects status inconsistent with actual dates", () => {
    expect(check({ status: "IN_PROGRESS" })[0]?.field).toBe("status");
    expect(check({ status: "NOT_STARTED", actualStart: "2026-01-05" })[0]?.field).toBe("status");
    expect(check({ status: "IN_PROGRESS", actualStart: "2026-01-05" })).toEqual([]);
  });
});

describe("INVALID_PERCENTAGE and INVALID_DURATION", () => {
  const check = (overrides: Partial<ActivityInput>) => {
    const s = cleanSchedule();
    s.activities = s.activities.map((a) => (a.activityId === "A" ? { ...a, ...overrides } : a));
    return rules(validateSchedule(s).issues);
  };

  it("rejects percentages outside 0–100 or not a number", () => {
    expect(check({ physicalPercentComplete: 101 })).toEqual(["INVALID_PERCENTAGE"]);
    expect(check({ physicalPercentComplete: -1 })).toEqual(["INVALID_PERCENTAGE"]);
    expect(check({ durationPercentComplete: Number.NaN })).toEqual(["INVALID_PERCENTAGE"]);
    expect(check({ physicalPercentComplete: 100 })).toEqual([]);
  });

  it("rejects negative durations and milestones with duration", () => {
    expect(check({ originalDuration: -1 })).toEqual(["INVALID_DURATION"]);
    expect(check({ remainingDuration: -0.5 })).toEqual(["INVALID_DURATION"]);
    expect(check({ activityType: "FINISH_MILESTONE", originalDuration: 5 })).toContain("INVALID_DURATION");
  });
});
