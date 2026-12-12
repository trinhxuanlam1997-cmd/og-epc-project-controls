import { describe, expect, it } from "vitest";
import { criticalActivities, floatDistribution } from "./float-analysis";
import { makeActivity } from "./test-fixtures";

// Baseline finish 2026-01-11; float = baselineTotalFloat − slip.
const acts = [
  makeActivity({ id: "neg", baselineTotalFloat: 2, currentFinish: "2026-01-16" }), // -3
  makeActivity({ id: "zero", baselineTotalFloat: 0 }), // 0
  makeActivity({ id: "five", baselineTotalFloat: 5 }), // 5
  makeActivity({ id: "forty", baselineTotalFloat: 40 }), // 40
  makeActivity({ id: "done", baselineTotalFloat: 0, currentFinish: "2026-01-03" }), // completed → excluded
];

describe("float analysis", () => {
  it("buckets current float for incomplete activities", () => {
    const dist = floatDistribution(acts, "2026-01-05");
    expect(dist.map((b) => b.count)).toEqual([1, 1, 1, 0, 0, 1]);
  });

  it("lists critical activities sorted by float", () => {
    const list = criticalActivities(acts, "2026-01-05");
    expect(list.map((s) => s.activity.id)).toEqual(["neg", "zero"]);
  });
});
