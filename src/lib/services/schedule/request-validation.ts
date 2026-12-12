/** Validation of schedule-analysis requests from the browser. */
import { LOGIC_RULES } from "@/lib/domain/cpm/logic-validation";
import { BadRequestError, isoDate } from "../import/request-validation";
import type { ScheduleSettings } from "./schedule-repository";

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T => {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new BadRequestError(`${what} must be one of ${allowed.join(", ")}.`);
  return v as T;
};
const num = (v: unknown, what: string, minV: number, maxV: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < minV || v > maxV) throw new BadRequestError(`${what} must be a number from ${minV} to ${maxV}.`);
  return v;
};

export function parseScheduleSettings(json: unknown): Omit<ScheduleSettings, "defaultCalendarCode"> {
  if (typeof json !== "object" || json === null) throw new BadRequestError("Settings are required.");
  const o = json as Record<string, unknown>;
  const critical = num(o.criticalThresholdDays, "Critical threshold", -1000, 1000);
  const near = num(o.nearCriticalThresholdDays, "Near-critical threshold", -1000, 1000);
  if (near < critical) throw new BadRequestError("The near-critical threshold must be at least the critical threshold.");
  return {
    progressMode: oneOf(o.progressMode, ["RETAINED_LOGIC", "PROGRESS_OVERRIDE"] as const, "Progress mode"),
    lagCalendar: oneOf(o.lagCalendar, ["PREDECESSOR", "SUCCESSOR", "TWENTY_FOUR_HOUR", "PROJECT_DEFAULT"] as const, "Lag calendar"),
    totalFloatMode: oneOf(o.totalFloatMode, ["FINISH_FLOAT", "START_FLOAT", "SMALLEST"] as const, "Total float mode"),
    criticalDefinition: oneOf(o.criticalDefinition, ["TOTAL_FLOAT", "LONGEST_PATH"] as const, "Critical definition"),
    openEndedCritical: o.openEndedCritical === true,
    mustFinishBy: o.mustFinishBy === null || o.mustFinishBy === "" || o.mustFinishBy === undefined ? null : isoDate(o.mustFinishBy, "Must finish by"),
    criticalThresholdDays: critical,
    nearCriticalThresholdDays: near,
    excessiveLagDays: num(o.excessiveLagDays, "Excessive lag", 0, 10000),
  };
}

export function parseException(json: unknown): { rule: string; activityCode: string; relatedCode: string; reason: string } {
  if (typeof json !== "object" || json === null) throw new BadRequestError("Exception is required.");
  const o = json as Record<string, unknown>;
  const rule = oneOf(o.rule, Object.keys(LOGIC_RULES), "Rule");
  const text = (v: unknown, what: string, max: number, min = 1) => {
    if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new BadRequestError(`${what} is required (${min}–${max} characters).`);
    return v.trim();
  };
  return {
    rule,
    activityCode: text(o.activityCode, "Activity ID", 100),
    relatedCode: typeof o.relatedCode === "string" ? o.relatedCode.trim().slice(0, 100) : "",
    reason: text(o.reason, "Reason", 1000, 5),
  };
}
