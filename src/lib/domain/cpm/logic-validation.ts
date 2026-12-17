/** Schedule logic checks (network quality) with approved exceptions. */
import { compareDates } from "../dates";
import { findCycles } from "@/lib/validation/schedule-integrity";
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export type LogicRule =
  | "OPEN_START"
  | "OPEN_FINISH"
  | "MISSING_PREDECESSOR"
  | "MISSING_SUCCESSOR"
  | "CIRCULAR_LOGIC"
  | "INVALID_RELATIONSHIP"
  | "EXCESSIVE_LAG"
  | "NEGATIVE_LAG"
  | "OUT_OF_SEQUENCE";

export const LOGIC_RULES: Record<LogicRule, { label: string; severity: "ERROR" | "WARNING"; description: string }> = {
  OPEN_START: { label: "Open Start", severity: "WARNING", description: "Activity has no predecessor." },
  OPEN_FINISH: { label: "Open Finish", severity: "WARNING", description: "Activity has no successor." },
  MISSING_PREDECESSOR: { label: "Missing Predecessor (start)", severity: "WARNING", description: "Only FF / SF predecessors: nothing drives the start (dangling start)." },
  MISSING_SUCCESSOR: { label: "Missing Successor (finish)", severity: "WARNING", description: "Only SS / SF successors: the finish drives nothing (dangling finish)." },
  CIRCULAR_LOGIC: { label: "Circular Logic", severity: "ERROR", description: "Activity is part of a logic loop; CPM cannot be calculated." },
  INVALID_RELATIONSHIP: { label: "Invalid Relationship", severity: "ERROR", description: "Relationship to an unknown activity, to itself, or not valid for a milestone type." },
  EXCESSIVE_LAG: { label: "Excessive Lag", severity: "WARNING", description: "Lag larger than the configured limit (hides work or logic)." },
  NEGATIVE_LAG: { label: "Negative Lag / Lead", severity: "WARNING", description: "Lead (negative lag) on the relationship." },
  OUT_OF_SEQUENCE: { label: "Out-of-Sequence Progress", severity: "WARNING", description: "Progress recorded against the logic (successor started / finished before the predecessor allows)." },
};

export interface LogicActivity {
  id: string;
  type: ActivityType;
  status: ActivityStatus;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
}

export interface LogicRelationship {
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
}

export interface LogicException {
  rule: string;
  activityCode: string;
  relatedCode: string;
  reason: string;
  approvedByName: string | null;
  approvedAt: string;
}

export interface LogicFinding {
  rule: LogicRule;
  severity: "ERROR" | "WARNING";
  activityId: string;
  relatedId: string;
  message: string;
  exception: LogicException | null;
}

export interface LogicValidationResult {
  findings: LogicFinding[];
  /** Open findings (without approved exception) per rule. */
  counts: Record<LogicRule, number>;
  exceptionsApplied: number;
  /** True when CPM results can be trusted (no circular / invalid logic open). */
  networkValid: boolean;
}

const NO_LOGIC_TYPES: ReadonlySet<ActivityType> = new Set(["LEVEL_OF_EFFORT", "WBS_SUMMARY"]);

export function validateLogic(
  activities: readonly LogicActivity[],
  relationships: readonly LogicRelationship[],
  options: { excessiveLagDays: number },
  exceptions: readonly LogicException[] = [],
): LogicValidationResult {
  const raw: Array<Omit<LogicFinding, "severity" | "exception">> = [];
  const byId = new Map(activities.map((a) => [a.id, a]));
  const valid: LogicRelationship[] = [];

  for (const r of relationships) {
    const p = byId.get(r.predecessor);
    const s = byId.get(r.successor);
    if (!p || !s) {
      raw.push({ rule: "INVALID_RELATIONSHIP", activityId: p ? r.predecessor : r.successor, relatedId: p ? r.successor : r.predecessor, message: `Relationship ${r.predecessor} → ${r.successor} refers to an activity that does not exist.` });
      continue;
    }
    if (r.predecessor === r.successor) {
      raw.push({ rule: "INVALID_RELATIONSHIP", activityId: r.predecessor, relatedId: r.successor, message: "Relationship from an activity to itself." });
      continue;
    }
    if (s.type === "START_MILESTONE" && (r.type === "FF" || r.type === "SF")) {
      raw.push({ rule: "INVALID_RELATIONSHIP", activityId: r.successor, relatedId: r.predecessor, message: `${r.type} relationship into a start milestone (a start milestone has no finish).` });
    }
    if (p.type === "FINISH_MILESTONE" && (r.type === "SS" || r.type === "SF")) {
      raw.push({ rule: "INVALID_RELATIONSHIP", activityId: r.predecessor, relatedId: r.successor, message: `${r.type} relationship from a finish milestone (a finish milestone has no start).` });
    }
    if (r.lag < 0) raw.push({ rule: "NEGATIVE_LAG", activityId: r.successor, relatedId: r.predecessor, message: `Lead of ${-r.lag} d on ${r.predecessor} → ${r.successor} (${r.type}).` });
    if (Math.abs(r.lag) > options.excessiveLagDays) {
      raw.push({ rule: "EXCESSIVE_LAG", activityId: r.successor, relatedId: r.predecessor, message: `Lag ${r.lag} d on ${r.predecessor} → ${r.successor} exceeds ${options.excessiveLagDays} d.` });
    }
    // Out-of-sequence progress. A start milestone happens at the start of its day: an FS successor may
    // start on that same day (other predecessors finish at the end of their finish day).
    const fsOutOfSequence = (start: IsoDate, finish: IsoDate) => (p.type === "START_MILESTONE" ? compareDates(start, finish) < 0 : compareDates(start, finish) <= 0);
    const oos =
      (r.type === "FS" && s.actualStart && (!p.actualFinish || fsOutOfSequence(s.actualStart, p.actualFinish))) ||
      (r.type === "SS" && s.actualStart && (!p.actualStart || compareDates(s.actualStart, p.actualStart) < 0)) ||
      (r.type === "FF" && s.actualFinish && (!p.actualFinish || compareDates(s.actualFinish, p.actualFinish) < 0)) ||
      (r.type === "SF" && s.actualFinish && (!p.actualStart || compareDates(s.actualFinish, p.actualStart) < 0));
    if (oos) {
      raw.push({
        rule: "OUT_OF_SEQUENCE",
        activityId: r.successor,
        relatedId: r.predecessor,
        message: `${r.successor} ${r.type === "FS" || r.type === "SS" ? `started ${s.actualStart}` : `finished ${s.actualFinish}`} although ${r.type} predecessor ${r.predecessor} ${r.type === "FS" || r.type === "FF" ? (p.actualFinish ? `finished ${p.actualFinish}` : "has not finished") : p.actualStart ? `started ${p.actualStart}` : "has not started"}.`,
      });
    }
    valid.push(r);
  }

  // Open ends and dangling logic (incomplete activities with logic). Indexed once: O(N + E).
  const insOf = new Map<string, LogicRelationship[]>();
  const outsOf = new Map<string, LogicRelationship[]>();
  for (const r of valid) {
    const i = insOf.get(r.successor);
    if (i) i.push(r);
    else insOf.set(r.successor, [r]);
    const o = outsOf.get(r.predecessor);
    if (o) o.push(r);
    else outsOf.set(r.predecessor, [r]);
  }
  for (const a of activities) {
    if (a.status === "COMPLETED" || NO_LOGIC_TYPES.has(a.type)) continue;
    const ins = insOf.get(a.id) ?? [];
    const outs = outsOf.get(a.id) ?? [];
    if (a.type !== "START_MILESTONE") {
      if (ins.length === 0) raw.push({ rule: "OPEN_START", activityId: a.id, relatedId: "", message: "No predecessor." });
      else if (!ins.some((r) => r.type === "FS" || r.type === "SS")) raw.push({ rule: "MISSING_PREDECESSOR", activityId: a.id, relatedId: "", message: "Only FF / SF predecessors: the start is not driven by logic." });
    }
    if (a.type !== "FINISH_MILESTONE") {
      if (outs.length === 0) raw.push({ rule: "OPEN_FINISH", activityId: a.id, relatedId: "", message: "No successor." });
      else if (!outs.some((r) => r.type === "FS" || r.type === "FF")) raw.push({ rule: "MISSING_SUCCESSOR", activityId: a.id, relatedId: "", message: "Only SS / SF successors: the finish does not drive any activity." });
    }
  }

  // Circular logic
  const edges = new Map<string, string[]>();
  for (const r of valid) {
    const list = edges.get(r.predecessor);
    if (list) list.push(r.successor);
    else edges.set(r.predecessor, [r.successor]);
  }
  for (const cycle of findCycles([...byId.keys()], edges)) {
    for (const id of cycle) raw.push({ rule: "CIRCULAR_LOGIC", activityId: id, relatedId: "", message: `Logic loop: ${cycle.join(" → ")} → ${cycle[0]}.` });
  }

  const exceptionFor = (f: (typeof raw)[number]) =>
    exceptions.find((e) => e.rule === f.rule && e.activityCode === f.activityId && e.relatedCode === f.relatedId) ?? null;
  const findings: LogicFinding[] = raw.map((f) => ({ ...f, severity: LOGIC_RULES[f.rule].severity, exception: exceptionFor(f) }));
  const counts = Object.fromEntries(Object.keys(LOGIC_RULES).map((k) => [k, 0])) as Record<LogicRule, number>;
  for (const f of findings) if (!f.exception) counts[f.rule]++;
  return {
    findings,
    counts,
    exceptionsApplied: findings.filter((f) => f.exception).length,
    networkValid: counts.CIRCULAR_LOGIC === 0 && counts.INVALID_RELATIONSHIP === 0,
  };
}
