/**
 * Pre-write validation of schedule data (WBS, activities, relationships), e.g. an Excel or P6 import.
 * Pure functions: no I/O. Mirrors the database rules so errors are reported by row before anything
 * is written (CLAUDE.md rule 13).
 */
import { compareDates, isIsoDate } from "@/lib/domain/dates";
import type { IsoDate } from "@/lib/types/project";
import { INTEGRITY_RULES, type IntegrityRuleCode, type IssueSeverity } from "./integrity-rules";

export type ActivityStatusInput = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
export type ActivityTypeInput =
  | "TASK_DEPENDENT"
  | "RESOURCE_DEPENDENT"
  | "LEVEL_OF_EFFORT"
  | "START_MILESTONE"
  | "FINISH_MILESTONE"
  | "WBS_SUMMARY";
export type RelationshipTypeInput = "FS" | "SS" | "FF" | "SF";

export const RELATIONSHIP_TYPES: readonly RelationshipTypeInput[] = ["FS", "SS", "FF", "SF"];

export interface WbsInput {
  code: string;
  parentCode: string | null;
  name: string;
}

export interface ActivityInput {
  activityId: string;
  wbsCode: string | null;
  activityType: ActivityTypeInput;
  status: ActivityStatusInput;
  originalDuration?: number | null;
  remainingDuration?: number | null;
  baselineStart?: IsoDate | null;
  baselineFinish?: IsoDate | null;
  currentStart?: IsoDate | null;
  currentFinish?: IsoDate | null;
  actualStart?: IsoDate | null;
  actualFinish?: IsoDate | null;
  earlyStart?: IsoDate | null;
  earlyFinish?: IsoDate | null;
  lateStart?: IsoDate | null;
  lateFinish?: IsoDate | null;
  physicalPercentComplete?: number | null;
  durationPercentComplete?: number | null;
}

export interface RelationshipInput {
  predecessorId: string;
  successorId: string;
  type: string;
  lag?: number | null;
}

export interface ScheduleInput {
  wbs: readonly WbsInput[];
  activities: readonly ActivityInput[];
  relationships: readonly RelationshipInput[];
  /** Data date; actual dates must not be later. */
  dataDate?: IsoDate | null;
}

export type IssueEntity = "WBS" | "ACTIVITY" | "RELATIONSHIP";

export interface IntegrityIssue {
  rule: IntegrityRuleCode;
  severity: IssueSeverity;
  entity: IssueEntity;
  /** 1-based row number in the input list of that entity. */
  row: number;
  /** Activity ID, WBS code or "PRED → SUCC". */
  reference: string;
  field?: string;
  message: string;
}

export interface IntegrityReport {
  issues: IntegrityIssue[];
  errorCount: number;
  warningCount: number;
  /** True when there are no ERROR issues (warnings do not block a write). */
  isValid: boolean;
}

const OPEN_START_EXEMPT: ReadonlySet<ActivityTypeInput> = new Set(["START_MILESTONE", "LEVEL_OF_EFFORT", "WBS_SUMMARY"]);
const OPEN_END_EXEMPT: ReadonlySet<ActivityTypeInput> = new Set(["FINISH_MILESTONE", "LEVEL_OF_EFFORT", "WBS_SUMMARY"]);
const MILESTONES: ReadonlySet<ActivityTypeInput> = new Set(["START_MILESTONE", "FINISH_MILESTONE"]);

const normalizeId = (id: string) => id.trim().toUpperCase();

function issue(
  rule: IntegrityRuleCode,
  entity: IssueEntity,
  row: number,
  reference: string,
  message: string,
  field?: string,
): IntegrityIssue {
  return { rule, severity: INTEGRITY_RULES[rule].severity, entity, row, reference, message, ...(field ? { field } : {}) };
}

// ---------------------------------------------------------------------------
// WBS
// ---------------------------------------------------------------------------
export function validateWbs(wbs: readonly WbsInput[]): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const firstRow = new Map<string, number>();
  wbs.forEach((node, i) => {
    const key = node.code.trim();
    if (!key) {
      issues.push(issue("MISSING_WBS", "WBS", i + 1, "", "WBS code is empty", "code"));
      return;
    }
    const seen = firstRow.get(key);
    if (seen !== undefined) {
      issues.push(issue("DUPLICATE_WBS_CODE", "WBS", i + 1, key, `WBS code "${key}" already used on row ${seen}`, "code"));
    } else {
      firstRow.set(key, i + 1);
    }
  });

  const parentOf = new Map<string, string | null>();
  for (const node of wbs) {
    if (!parentOf.has(node.code.trim())) parentOf.set(node.code.trim(), node.parentCode?.trim() || null);
  }

  wbs.forEach((node, i) => {
    const parent = node.parentCode?.trim();
    if (parent && !parentOf.has(parent)) {
      issues.push(issue("MISSING_WBS", "WBS", i + 1, node.code, `Parent WBS "${parent}" does not exist`, "parentCode"));
    }
  });

  // Cycle detection: walk up the parent chain.
  const reported = new Set<string>();
  wbs.forEach((node, i) => {
    const start = node.code.trim();
    const visited = new Set<string>([start]);
    let current = parentOf.get(start) ?? null;
    while (current) {
      if (current === start) {
        if (!reported.has(start)) {
          reported.add(start);
          issues.push(issue("CIRCULAR_WBS", "WBS", i + 1, start, `WBS "${start}" is its own ancestor`, "parentCode"));
        }
        break;
      }
      if (visited.has(current)) break; // loop above this node, reported for its members
      visited.add(current);
      current = parentOf.get(current) ?? null;
    }
  });
  return issues;
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------
const DATE_FIELDS = [
  "baselineStart",
  "baselineFinish",
  "currentStart",
  "currentFinish",
  "actualStart",
  "actualFinish",
  "earlyStart",
  "earlyFinish",
  "lateStart",
  "lateFinish",
] as const satisfies readonly (keyof ActivityInput)[];

const DATE_PAIRS: ReadonlyArray<[keyof ActivityInput, keyof ActivityInput, string]> = [
  ["baselineStart", "baselineFinish", "Baseline"],
  ["currentStart", "currentFinish", "Current"],
  ["earlyStart", "earlyFinish", "Early"],
  ["lateStart", "lateFinish", "Late"],
  ["actualStart", "actualFinish", "Actual"],
];

function isValidPercent(value: number | null | undefined): boolean {
  return value === null || value === undefined || (Number.isFinite(value) && value >= 0 && value <= 100);
}

export function validateActivity(
  a: ActivityInput,
  row: number,
  wbsCodes: ReadonlySet<string>,
  dataDate?: IsoDate | null,
): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const ref = a.activityId;
  const push = (rule: IntegrityRuleCode, message: string, field?: string) =>
    issues.push(issue(rule, "ACTIVITY", row, ref, message, field));

  if (!a.activityId.trim()) push("DUPLICATE_ACTIVITY_ID", "Activity ID is empty", "activityId");

  const wbs = a.wbsCode?.trim();
  if (!wbs) push("MISSING_WBS", "Activity has no WBS", "wbsCode");
  else if (!wbsCodes.has(wbs)) push("MISSING_WBS", `WBS "${wbs}" does not exist`, "wbsCode");

  // Dates must parse.
  let datesParse = true;
  for (const field of DATE_FIELDS) {
    const value = a[field];
    if (value !== null && value !== undefined && !isIsoDate(value)) {
      push("INVALID_ACTIVITY_DATES", `${field} "${value}" is not a valid date (YYYY-MM-DD)`, field);
      datesParse = false;
    }
  }

  if (datesParse) {
    for (const [s, f, label] of DATE_PAIRS) {
      const start = a[s] as IsoDate | null | undefined;
      const finish = a[f] as IsoDate | null | undefined;
      if (start && finish && compareDates(finish, start) < 0) {
        push("INVALID_ACTIVITY_DATES", `${label} finish ${finish} is before ${label.toLowerCase()} start ${start}`, f);
      }
    }
    if (a.actualFinish && !a.actualStart) {
      push("INVALID_ACTIVITY_DATES", "Actual finish without actual start", "actualStart");
    }
    if (dataDate) {
      if (a.actualStart && compareDates(a.actualStart, dataDate) > 0) {
        push("INVALID_ACTIVITY_DATES", `Actual start ${a.actualStart} is after the data date ${dataDate}`, "actualStart");
      }
      if (a.actualFinish && compareDates(a.actualFinish, dataDate) > 0) {
        push("INVALID_ACTIVITY_DATES", `Actual finish ${a.actualFinish} is after the data date ${dataDate}`, "actualFinish");
      }
    }
  }

  const statusOk =
    (a.status === "NOT_STARTED" && !a.actualStart && !a.actualFinish) ||
    (a.status === "IN_PROGRESS" && !!a.actualStart && !a.actualFinish) ||
    (a.status === "COMPLETED" && !!a.actualStart && !!a.actualFinish);
  if (!statusOk) push("INVALID_ACTIVITY_DATES", `Status ${a.status} is inconsistent with actual start/finish`, "status");

  if (!isValidPercent(a.physicalPercentComplete)) {
    push("INVALID_PERCENTAGE", `Physical % complete ${a.physicalPercentComplete} is outside 0–100`, "physicalPercentComplete");
  }
  if (!isValidPercent(a.durationPercentComplete)) {
    push("INVALID_PERCENTAGE", `Duration % complete ${a.durationPercentComplete} is outside 0–100`, "durationPercentComplete");
  }

  for (const field of ["originalDuration", "remainingDuration"] as const) {
    const v = a[field];
    if (v !== null && v !== undefined && (!Number.isFinite(v) || v < 0)) push("INVALID_DURATION", `${field} ${v} is negative or not a number`, field);
  }
  if (MILESTONES.has(a.activityType) && (a.originalDuration ?? 0) !== 0) {
    push("INVALID_DURATION", "Milestones must have zero original duration", "originalDuration");
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Relationships and logic
// ---------------------------------------------------------------------------

/**
 * Strongly connected components (iterative Tarjan) — every component with more than one node
 * is a loop in the logic. Returns components with ≥ 2 nodes, each sorted.
 */
export function findCycles(nodes: readonly string[], edges: ReadonlyMap<string, readonly string[]>): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];

  for (const root of nodes) {
    if (indices.has(root)) continue;
    const work: Array<{ node: string; next: number }> = [{ node: root, next: 0 }];
    indices.set(root, index);
    lowlink.set(root, index);
    index++;
    stack.push(root);
    onStack.add(root);

    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const successors = edges.get(frame.node) ?? [];
      if (frame.next < successors.length) {
        const succ = successors[frame.next++]!;
        if (!indices.has(succ)) {
          indices.set(succ, index);
          lowlink.set(succ, index);
          index++;
          stack.push(succ);
          onStack.add(succ);
          work.push({ node: succ, next: 0 });
        } else if (onStack.has(succ)) {
          lowlink.set(frame.node, Math.min(lowlink.get(frame.node)!, indices.get(succ)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) lowlink.set(parent.node, Math.min(lowlink.get(parent.node)!, lowlink.get(frame.node)!));
      if (lowlink.get(frame.node) === indices.get(frame.node)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.node);
        if (component.length > 1) result.push(component.sort());
      }
    }
  }
  return result;
}

export function validateRelationships(
  relationships: readonly RelationshipInput[],
  activities: readonly ActivityInput[],
): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const known = new Set(activities.map((a) => a.activityId.trim()));
  const seenPairs = new Map<string, number>();
  const edges = new Map<string, string[]>();
  const hasPredecessor = new Set<string>();
  const hasSuccessor = new Set<string>();

  relationships.forEach((r, i) => {
    const row = i + 1;
    const pred = r.predecessorId.trim();
    const succ = r.successorId.trim();
    const ref = `${pred} → ${succ}`;
    const push = (rule: IntegrityRuleCode, message: string, field?: string) =>
      issues.push(issue(rule, "RELATIONSHIP", row, ref, message, field));

    if (!RELATIONSHIP_TYPES.includes(r.type as RelationshipTypeInput)) {
      push("INVALID_RELATIONSHIP_TYPE", `Relationship type "${r.type}" is not one of FS, SS, FF, SF`, "type");
    }
    if (r.lag !== null && r.lag !== undefined && !Number.isFinite(r.lag)) push("INVALID_DURATION", "Lag is not a number", "lag");

    let valid = true;
    if (!known.has(pred)) {
      push("UNKNOWN_RELATIONSHIP_ACTIVITY", `Predecessor "${pred}" does not exist`, "predecessorId");
      valid = false;
    }
    if (!known.has(succ)) {
      push("UNKNOWN_RELATIONSHIP_ACTIVITY", `Successor "${succ}" does not exist`, "successorId");
      valid = false;
    }
    if (pred === succ) {
      push("SELF_RELATIONSHIP", `Activity "${pred}" cannot be its own predecessor`);
      valid = false;
    }
    if (!valid) return;

    const key = `${pred}\u0000${succ}`;
    const first = seenPairs.get(key);
    if (first !== undefined) {
      push("DUPLICATE_RELATIONSHIP", `Duplicate of relationship on row ${first}`);
      return;
    }
    seenPairs.set(key, row);
    const list = edges.get(pred);
    if (list) list.push(succ);
    else edges.set(pred, [succ]);
    hasPredecessor.add(succ);
    hasSuccessor.add(pred);
  });

  for (const cycle of findCycles([...known], edges)) {
    const loop = cycle.join(" → ");
    issues.push(
      issue("CIRCULAR_RELATIONSHIP", "RELATIONSHIP", 0, loop, `Circular logic between activities: ${loop}`),
    );
  }

  activities.forEach((a, i) => {
    const id = a.activityId.trim();
    if (!id) return;
    if (!OPEN_START_EXEMPT.has(a.activityType) && !hasPredecessor.has(id)) {
      issues.push(issue("MISSING_PREDECESSOR", "ACTIVITY", i + 1, id, `Activity "${id}" has no predecessor (open start)`));
    }
    if (!OPEN_END_EXEMPT.has(a.activityType) && !hasSuccessor.has(id)) {
      issues.push(issue("MISSING_SUCCESSOR", "ACTIVITY", i + 1, id, `Activity "${id}" has no successor (open end)`));
    }
  });
  return issues;
}

// ---------------------------------------------------------------------------
// Whole schedule
// ---------------------------------------------------------------------------
export function validateSchedule(input: ScheduleInput): IntegrityReport {
  const issues: IntegrityIssue[] = [...validateWbs(input.wbs)];
  const wbsCodes = new Set(input.wbs.map((w) => w.code.trim()).filter(Boolean));

  const firstRow = new Map<string, { row: number; id: string }>();
  input.activities.forEach((a, i) => {
    const row = i + 1;
    issues.push(...validateActivity(a, row, wbsCodes, input.dataDate));
    if (!a.activityId.trim()) return;
    const key = normalizeId(a.activityId);
    const first = firstRow.get(key);
    if (first) {
      const how = first.id === a.activityId.trim() ? "" : " (case/space-insensitive)";
      issues.push(
        issue("DUPLICATE_ACTIVITY_ID", "ACTIVITY", row, a.activityId, `Activity ID duplicates row ${first.row}${how}`, "activityId"),
      );
    } else {
      firstRow.set(key, { row, id: a.activityId.trim() });
    }
  });

  issues.push(...validateRelationships(input.relationships, input.activities));

  const errorCount = issues.filter((x) => x.severity === "ERROR").length;
  return { issues, errorCount, warningCount: issues.length - errorCount, isValid: errorCount === 0 };
}
