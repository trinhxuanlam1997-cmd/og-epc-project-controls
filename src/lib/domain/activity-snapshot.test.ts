import { describe, expect, it } from "vitest";
import {
  activityStatusAt,
  currentPercentAt,
  currentTotalFloat,
  plannedPercentAt,
  snapshotActivity,
} from "./activity-snapshot";
import { makeActivity } from "./test-fixtures";

describe("activity snapshot", () => {
  const late = makeActivity({
    plannedStart: "2026-01-01",
    plannedFinish: "2026-01-11",
    currentStart: "2026-01-03",
    currentFinish: "2026-01-23",
    baselineTotalFloat: 5,
  });

  it("computes planned and current percent independently", () => {
    expect(plannedPercentAt(late, "2026-01-06")).toBe(50);
    expect(currentPercentAt(late, "2026-01-13")).toBe(50);
  });

  it("derives current total float from finish slippage", () => {
    expect(currentTotalFloat(late)).toBe(5 - 12);
    expect(currentTotalFloat(makeActivity({ currentFinish: "2026-01-09" }))).toBe(12);
  });

  it("derives status from current dates", () => {
    expect(activityStatusAt(late, "2026-01-02")).toBe("Not Started");
    expect(activityStatusAt(late, "2026-01-03")).toBe("Not Started");
    expect(activityStatusAt(late, "2026-01-04")).toBe("In Progress");
    expect(activityStatusAt(late, "2026-01-23")).toBe("Completed");
  });

  it("builds a full snapshot with variance, PPI and criticality", () => {
    const s = snapshotActivity(late, "2026-01-13");
    expect(s.plannedPercent).toBe(100);
    expect(s.actualPercent).toBe(50);
    expect(s.variance).toBe(-50);
    expect(s.ppi).toBe(0.5);
    expect(s.finishVarianceDays).toBe(12);
    expect(s.totalFloat).toBe(-7);
    expect(s.isCritical).toBe(true);
  });

  it("does not flag completed activities as critical", () => {
    const s = snapshotActivity(late, "2026-02-01");
    expect(s.status).toBe("Completed");
    expect(s.isCritical).toBe(false);
  });

  it("flags zero-float activities as critical", () => {
    const s = snapshotActivity(makeActivity({ baselineTotalFloat: 0 }), "2026-01-05");
    expect(s.isCritical).toBe(true);
  });
});
