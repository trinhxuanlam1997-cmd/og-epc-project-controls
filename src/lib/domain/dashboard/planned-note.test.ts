import { describe, expect, it } from "vitest";
import { plannedProgressNote } from "./planned-note";

const base = { plannedPct: 40, missingPlanned: 0, weightedActivities: 5, source: "ACTIVITY_BL_DATES" as const, hasActiveBaseline: false };

describe("plannedProgressNote", () => {
  it("is null when every weighted activity has planned dates", () => {
    expect(plannedProgressNote(base)).toBeNull();
  });

  it("explains a missing Planned % when the weighting uses Active baseline and none exists", () => {
    expect(plannedProgressNote({ ...base, plannedPct: null, missingPlanned: 5, source: "ACTIVE_BASELINE" })).toBe(
      "No planned dates: the project has no active baseline (weighting uses Active baseline)",
    );
  });

  it("names activities missing from an existing active baseline", () => {
    expect(plannedProgressNote({ ...base, missingPlanned: 2, source: "ACTIVE_BASELINE", hasActiveBaseline: true })).toBe(
      "2 of 5 activities without planned dates (activities not in the active baseline)",
    );
  });

  it("names blank BL dates for the activity BL dates source", () => {
    expect(plannedProgressNote({ ...base, plannedPct: null, missingPlanned: 5 })).toBe("No planned dates: BL Start / BL Finish blank");
    expect(plannedProgressNote({ ...base, missingPlanned: 1 })).toBe("1 of 5 activities without planned dates (BL Start / BL Finish blank)");
  });
});
