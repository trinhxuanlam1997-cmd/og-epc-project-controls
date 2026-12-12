import { describe, expect, it } from "vitest";
import { parseException, parseScheduleSettings } from "./request-validation";

const valid = { progressMode: "RETAINED_LOGIC", lagCalendar: "SUCCESSOR", totalFloatMode: "SMALLEST", criticalDefinition: "LONGEST_PATH", openEndedCritical: true, mustFinishBy: "2027-06-30", criticalThresholdDays: 0, nearCriticalThresholdDays: 10, excessiveLagDays: 20 };

describe("schedule request validation", () => {
  it("accepts valid settings and rejects inconsistent thresholds / unknown options", () => {
    expect(parseScheduleSettings(valid)).toMatchObject({ mustFinishBy: "2027-06-30", criticalDefinition: "LONGEST_PATH" });
    expect(parseScheduleSettings({ ...valid, mustFinishBy: "" }).mustFinishBy).toBeNull();
    expect(() => parseScheduleSettings({ ...valid, nearCriticalThresholdDays: -1 })).toThrow(/near-critical/);
    expect(() => parseScheduleSettings({ ...valid, progressMode: "ACTUAL_DATES" })).toThrow(/Progress mode/);
    expect(() => parseScheduleSettings({ ...valid, criticalThresholdDays: "5" })).toThrow(/Critical threshold/);
  });
  it("exceptions need a known rule and a reason", () => {
    expect(parseException({ rule: "OPEN_START", activityCode: "A-1", reason: "Contract start" }).relatedCode).toBe("");
    expect(() => parseException({ rule: "ANY", activityCode: "A-1", reason: "x" })).toThrow(/Rule/);
    expect(() => parseException({ rule: "OPEN_START", activityCode: "A-1", reason: "ok" })).toThrow(/Reason/);
  });
});
