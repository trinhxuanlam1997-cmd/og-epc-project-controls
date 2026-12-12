/**
 * Effective activity weights from an approved weighting configuration.
 *
 *   effective weight(a) = GroupWeight(g) × RawWeight(a) / Σ RawWeight(activities of g)
 *
 * - Raw weight: budgeted manhours, 1 (equal) or a manual % (manual % must total 100 within each group).
 * - Group weight: DERIVED = Σ raw of the group ÷ Σ raw of the project; MANUAL = entered % (total 100).
 * - Without grouping (NONE) the whole project is one group.
 * Effective weights are fractions of the project and total 1. Any ERROR finding makes the weighting
 * invalid: the engine then refuses to calculate rather than guess.
 */
import type { WeightLevel } from "@/lib/types/database";
import { PHASE_LABEL, UNWEIGHTED_TYPES, type EngineActivity, type Finding, type ManualWeight, type WeightingConfig } from "./types";

export const SUM_TOLERANCE = 0.01;

export interface WeightGroup {
  key: string;
  label: string;
  /** Fraction of the project (0–1). */
  weight: number;
  /** Manually entered % (MANUAL group method). */
  enteredPct: number | null;
  activityCount: number;
  rawTotal: number;
}

export interface WeightingResult {
  valid: boolean;
  /** Activity uuid → effective weight (fraction of the project). Unweighted activities are absent. */
  weights: Map<string, number>;
  groups: WeightGroup[];
  /** Milestones, LOE and WBS summaries (no work content). */
  excludedActivities: number;
  findings: Finding[];
}

export const GROUP_LEVEL: Record<Exclude<WeightingConfig["groupDimension"], "NONE">, WeightLevel> = {
  PHASE: "PHASE",
  WBS: "WBS",
  DISCIPLINE: "DISCIPLINE",
  AREA: "AREA",
  SYSTEM: "SYSTEM",
};

/** Group of an activity for the configured dimension (null = not assigned). */
export function groupOf(a: EngineActivity, config: Pick<WeightingConfig, "groupDimension" | "groupWbsLevel">): { key: string; label: string } | null {
  switch (config.groupDimension) {
    case "NONE":
      return { key: "PROJECT", label: "Project" };
    case "PHASE":
      return a.phase ? { key: a.phase, label: PHASE_LABEL[a.phase] } : null;
    case "WBS": {
      const node = a.wbsPath[(config.groupWbsLevel ?? 1) - 1];
      return node ? { key: node.id, label: `${node.code} ${node.name}` } : null;
    }
    case "DISCIPLINE":
      return a.discipline ? { key: a.discipline.id, label: `${a.discipline.code} ${a.discipline.name}` } : null;
    case "AREA":
      return a.area ? { key: a.area.id, label: `${a.area.code} ${a.area.name}` } : null;
    case "SYSTEM":
      return a.system ? { key: a.system.id, label: `${a.system.code} ${a.system.name}` } : null;
  }
}

const isValidNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function buildWeights(
  activities: readonly EngineActivity[],
  config: Pick<WeightingConfig, "activityWeightMethod" | "groupDimension" | "groupWbsLevel" | "groupWeightMethod">,
  manual: readonly ManualWeight[] = [],
): WeightingResult {
  const findings: Finding[] = [];
  const error = (code: string, message: string, extra: Partial<Finding> = {}) => findings.push({ severity: "ERROR", code, message, ...extra });
  const warning = (code: string, message: string, extra: Partial<Finding> = {}) => findings.push({ severity: "WARNING", code, message, ...extra });

  const eligible = activities.filter((a) => !UNWEIGHTED_TYPES.has(a.type));
  const excludedActivities = activities.length - eligible.length;
  if (eligible.length === 0) error("NO_WEIGHTED_ACTIVITIES", "The project has no activities with work content to weight.");

  const manualActivity = new Map<string, number>();
  const manualGroup = new Map<string, number>();
  const groupLevel = config.groupDimension === "NONE" ? null : GROUP_LEVEL[config.groupDimension];
  for (const m of manual) {
    if (m.level === "ACTIVITY") manualActivity.set(m.refKey, m.weight);
    else if (m.level === groupLevel) manualGroup.set(m.refKey, m.weight);
  }

  // --- groups ----------------------------------------------------------------
  const groupMembers = new Map<string, { label: string; members: EngineActivity[] }>();
  let unassigned = 0;
  for (const a of eligible) {
    const g = groupOf(a, config);
    if (!g) {
      unassigned++;
      const groupNeeded = config.groupWeightMethod === "MANUAL" || config.activityWeightMethod === "MANUAL";
      if (groupNeeded) {
        error("MISSING_GROUP", `Activity has no ${config.groupDimension.toLowerCase()} assigned; it cannot receive a weight.`, { activityId: a.activityId });
        continue;
      }
      const entry = groupMembers.get("UNASSIGNED") ?? { label: "Unassigned", members: [] };
      entry.members.push(a);
      groupMembers.set("UNASSIGNED", entry);
      continue;
    }
    const entry = groupMembers.get(g.key) ?? { label: g.label, members: [] };
    entry.members.push(a);
    groupMembers.set(g.key, entry);
  }
  if (unassigned > 0 && config.groupWeightMethod === "DERIVED" && config.activityWeightMethod !== "MANUAL") {
    warning("UNASSIGNED_GROUP", `${unassigned} activity(ies) have no ${config.groupDimension.toLowerCase()}; they are reported as "Unassigned".`);
  }

  // --- raw activity weights -------------------------------------------------------
  const raw = new Map<string, number>();
  for (const [key, { members }] of groupMembers) {
    let manualSum = 0;
    for (const a of members) {
      switch (config.activityWeightMethod) {
        case "BUDGET_MANHOURS":
          if (!isValidNumber(a.budgetedManhours) || a.budgetedManhours <= 0) {
            error("MISSING_WEIGHT", "Budgeted manhours are missing or zero: the activity has no weight.", { activityId: a.activityId });
          } else raw.set(a.uuid, a.budgetedManhours);
          break;
        case "EQUAL":
          raw.set(a.uuid, 1);
          break;
        case "MANUAL": {
          const w = manualActivity.get(a.uuid);
          if (w === undefined) error("MISSING_WEIGHT", "No activity weight entered.", { activityId: a.activityId, groupKey: key });
          else if (!isValidNumber(w) || w < 0 || w > 100) error("INVALID_WEIGHT", `Activity weight ${String(w)} is not between 0 and 100.`, { activityId: a.activityId, groupKey: key });
          else {
            raw.set(a.uuid, w);
            manualSum += w;
          }
          break;
        }
      }
    }
    if (config.activityWeightMethod === "MANUAL" && members.every((a) => raw.has(a.uuid)) && Math.abs(manualSum - 100) > SUM_TOLERANCE) {
      error("WEIGHT_SUM_NOT_100", `Activity weights in ${groupMembers.get(key)!.label} total ${round4(manualSum)}%, not 100%.`, { groupKey: key });
    }
  }
  const eligibleIds = new Set(eligible.map((a) => a.uuid));
  const knownIds = new Set(activities.map((a) => a.uuid));
  for (const [ref] of manualActivity) {
    if (!knownIds.has(ref)) warning("ORPHAN_WEIGHT", "A weight is entered for an activity that no longer exists; it is ignored.");
    else if (!eligibleIds.has(ref)) warning("ORPHAN_WEIGHT", "A weight is entered for a milestone / LOE / WBS summary; it is ignored.", { activityId: activities.find((a) => a.uuid === ref)?.activityId });
  }

  // --- group weights -------------------------------------------------------------------
  const rawTotal = [...raw.values()].reduce((s, v) => s + v, 0);
  const groups: WeightGroup[] = [];
  let enteredTotal = 0;
  for (const [key, { label, members }] of groupMembers) {
    const groupRaw = members.reduce((s, a) => s + (raw.get(a.uuid) ?? 0), 0);
    let weight = 0;
    let enteredPct: number | null = null;
    if (config.groupWeightMethod === "MANUAL") {
      const w = manualGroup.get(key);
      if (w === undefined) error("MISSING_WEIGHT", `No weight entered for ${label}.`, { groupKey: key });
      else if (!isValidNumber(w) || w < 0 || w > 100) error("INVALID_WEIGHT", `Weight ${String(w)} of ${label} is not between 0 and 100.`, { groupKey: key });
      else {
        enteredPct = w;
        enteredTotal += w;
        weight = w / 100;
        if (w === 0) warning("ZERO_GROUP_WEIGHT", `${label} has weight 0%: its activities do not count in overall progress.`, { groupKey: key });
      }
      if (groupRaw <= 0 && (w ?? 0) > 0) error("ZERO_TOTAL_WEIGHT", `${label} has a weight but none of its activities has a weight.`, { groupKey: key });
    } else {
      weight = rawTotal > 0 ? groupRaw / rawTotal : 0;
    }
    groups.push({ key, label, weight, enteredPct, activityCount: members.length, rawTotal: groupRaw });
  }
  if (config.groupWeightMethod === "MANUAL") {
    for (const [ref] of manualGroup) {
      if (!groupMembers.has(ref)) warning("ORPHAN_WEIGHT", "A group weight is entered for a group without weighted activities; it is ignored.", { groupKey: ref });
    }
    const allEntered = [...groupMembers.keys()].every((k) => manualGroup.has(k));
    if (allEntered && Math.abs(enteredTotal - 100) > SUM_TOLERANCE) {
      error("WEIGHT_SUM_NOT_100", `${config.groupDimension} weights total ${round4(enteredTotal)}%, not 100%.`);
    }
  } else if (rawTotal <= 0 && eligible.length > 0) {
    error("ZERO_TOTAL_WEIGHT", "Total weight of the project is zero.");
  }

  // --- effective weights ------------------------------------------------------------------
  const weights = new Map<string, number>();
  const valid = !findings.some((f) => f.severity === "ERROR");
  if (valid) {
    for (const g of groups) {
      const members = groupMembers.get(g.key)!.members;
      for (const a of members) {
        const r = raw.get(a.uuid) ?? 0;
        weights.set(a.uuid, g.rawTotal > 0 ? (g.weight * r) / g.rawTotal : 0);
      }
    }
  }
  groups.sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
  return { valid, weights, groups, excludedActivities, findings };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
