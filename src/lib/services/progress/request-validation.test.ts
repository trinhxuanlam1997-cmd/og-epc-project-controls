import { describe, expect, it } from "vitest";
import { parseWeights, parseWeightingSettings } from "./request-validation";

const base = {
  name: "Config",
  activityWeightMethod: "MANUAL",
  groupDimension: "WBS",
  groupWbsLevel: 2,
  groupWeightMethod: "MANUAL",
  actualProgressBasis: "PHYSICAL",
  plannedProgressMethod: "LINEAR_WORKING_DAYS",
  plannedDatesSource: "ACTIVITY_BL_DATES",
};

describe("parseWeightingSettings", () => {
  it("accepts valid settings", () => {
    expect(parseWeightingSettings(base)).toMatchObject({ groupWbsLevel: 2, groupWeightMethod: "MANUAL" });
  });
  it("forces DERIVED group weights without grouping and drops the WBS level", () => {
    expect(parseWeightingSettings({ ...base, groupDimension: "NONE" })).toMatchObject({ groupWeightMethod: "DERIVED", groupWbsLevel: null });
  });
  it("rejects unknown methods, missing names and bad WBS levels", () => {
    expect(() => parseWeightingSettings({ ...base, activityWeightMethod: "GUESS" })).toThrow(/Activity weight method/);
    expect(() => parseWeightingSettings({ ...base, name: " " })).toThrow(/name/);
    expect(() => parseWeightingSettings({ ...base, groupWbsLevel: 0 })).toThrow(/WBS level/);
  });
});

describe("parseWeights", () => {
  it("accepts weights and rejects invalid ones", () => {
    expect(parseWeights([{ level: "PHASE", refKey: "ENGINEERING", weight: 12.5 }])).toHaveLength(1);
    expect(() => parseWeights([{ level: "PHASE", refKey: "X", weight: "10" }])).toThrow(/not a number/);
    expect(() => parseWeights([{ level: "PHASE", refKey: "X", weight: 101 }])).toThrow(/between 0 and 100/);
    expect(() => parseWeights([{ level: "USER", refKey: "X", weight: 1 }])).toThrow(/level/);
    expect(() => parseWeights([{ level: "PHASE", refKey: "X", weight: 1 }, { level: "PHASE", refKey: "X", weight: 2 }])).toThrow(/twice/);
  });
});
