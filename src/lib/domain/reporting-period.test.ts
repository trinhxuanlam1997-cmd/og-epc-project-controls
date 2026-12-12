import { describe, expect, it } from "vitest";
import { reportingDatesFor, timelineDatesFor } from "./reporting-period";

describe("reporting periods", () => {
  it("lists Friday cut-offs newest first up to the data date", () => {
    // 2026-01-01 is a Thursday → first Friday 2026-01-02.
    expect(reportingDatesFor({ startDate: "2026-01-01", dataDate: "2026-01-20" })).toEqual([
      "2026-01-16",
      "2026-01-09",
      "2026-01-02",
    ]);
  });

  it("falls back to the data date when no Friday has passed yet", () => {
    expect(reportingDatesFor({ startDate: "2026-01-03", dataDate: "2026-01-05" })).toEqual(["2026-01-05"]);
  });

  it("builds a weekly timeline that covers the end date", () => {
    const dates = timelineDatesFor("2026-01-01", "2026-01-12");
    expect(dates).toEqual(["2026-01-02", "2026-01-09", "2026-01-16"]);
  });
});
