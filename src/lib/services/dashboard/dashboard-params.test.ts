import { describe, expect, it } from "vitest";
import { parseDashboardParams } from "./dashboard-params";

describe("parseDashboardParams", () => {
  it("reads valid filters", () => {
    const p = parseDashboardParams({ discipline: "00000000-0000-4000-8000-000000000001", period: "month", mpFrom: "2026-01-01" });
    expect(p).toEqual({
      filter: { disciplineId: "00000000-0000-4000-8000-000000000001", areaId: null, contractorId: null },
      granularity: "MONTH",
      manpowerRange: { from: "2026-01-01", to: null },
    });
  });
  it("ignores invalid values", () => {
    const p = parseDashboardParams(new URLSearchParams("discipline=1%27%20or%201=1&area=x&period=year&mpTo=31/12/2026"));
    expect(p.filter).toEqual({ disciplineId: null, areaId: null, contractorId: null });
    expect(p.granularity).toBe("WEEK");
    expect(p.manpowerRange.to).toBeNull();
  });
});
