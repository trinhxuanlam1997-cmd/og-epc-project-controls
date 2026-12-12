/** Validation of weighting / progress requests coming from the browser. */
import type { ManualWeight } from "@/lib/domain/progress-engine/types";
import type { WeightLevel } from "@/lib/types/database";
import { BadRequestError } from "../import/request-validation";
import type { WeightingSettings } from "./weighting-service";

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T => {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new BadRequestError(`${what} must be one of ${allowed.join(", ")}.`);
  return v as T;
};

export function parseWeightingSettings(json: unknown): WeightingSettings {
  if (typeof json !== "object" || json === null) throw new BadRequestError("Settings are required.");
  const o = json as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (!name || name.length > 200) throw new BadRequestError("Configuration name is required (max 200 characters).");
  const groupDimension = oneOf(o.groupDimension, ["NONE", "PHASE", "WBS", "DISCIPLINE", "AREA", "SYSTEM"] as const, "Group dimension");
  let groupWbsLevel: number | null = null;
  if (groupDimension === "WBS") {
    if (typeof o.groupWbsLevel !== "number" || !Number.isInteger(o.groupWbsLevel) || o.groupWbsLevel < 1 || o.groupWbsLevel > 20) {
      throw new BadRequestError("WBS level must be a whole number from 1 to 20.");
    }
    groupWbsLevel = o.groupWbsLevel;
  }
  const description = typeof o.description === "string" && o.description.trim() ? o.description.trim().slice(0, 2000) : null;
  return {
    name,
    description,
    activityWeightMethod: oneOf(o.activityWeightMethod, ["BUDGET_MANHOURS", "EQUAL", "MANUAL"] as const, "Activity weight method"),
    groupDimension,
    groupWbsLevel,
    groupWeightMethod: groupDimension === "NONE" ? "DERIVED" : oneOf(o.groupWeightMethod, ["DERIVED", "MANUAL"] as const, "Group weight method"),
    actualProgressBasis: oneOf(o.actualProgressBasis, ["PHYSICAL", "DURATION"] as const, "Actual progress basis"),
    plannedProgressMethod: oneOf(o.plannedProgressMethod, ["LINEAR_CALENDAR_DAYS", "LINEAR_WORKING_DAYS"] as const, "Planned progress method"),
    plannedDatesSource: oneOf(o.plannedDatesSource, ["ACTIVE_BASELINE", "ACTIVITY_BL_DATES"] as const, "Planned dates source"),
  };
}

const LEVELS: readonly WeightLevel[] = ["ACTIVITY", "PHASE", "WBS", "DISCIPLINE", "AREA", "SYSTEM"];

/** Weights as entered. Range errors are reported by validation (not rejected here) except non-numbers. */
export function parseWeights(json: unknown): ManualWeight[] {
  if (!Array.isArray(json) || json.length > 50_000) throw new BadRequestError("Weights must be a list.");
  const seen = new Set<string>();
  return json.map((raw, i) => {
    const w = (raw ?? {}) as Record<string, unknown>;
    const level = oneOf(w.level, LEVELS, `Weight ${i + 1} level`);
    if (typeof w.refKey !== "string" || !w.refKey || w.refKey.length > 100) throw new BadRequestError(`Weight ${i + 1} has no reference.`);
    if (typeof w.weight !== "number" || !Number.isFinite(w.weight)) throw new BadRequestError(`Weight ${i + 1} is not a number.`);
    if (w.weight < 0 || w.weight > 100) throw new BadRequestError(`Weight ${i + 1} (${w.weight}) must be between 0 and 100.`);
    const key = `${level}:${w.refKey}`;
    if (seen.has(key)) throw new BadRequestError(`Weight ${i + 1} is entered twice.`);
    seen.add(key);
    return { level, refKey: w.refKey, weight: w.weight };
  });
}
