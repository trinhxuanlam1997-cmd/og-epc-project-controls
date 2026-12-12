import { describe, expect, it } from "vitest";
import { buildSyntheticSchedule, syntheticSpanDays } from "./synthetic-schedule";

const base = { projectCode: "SYN", activities: 2000, relationships: 5000, dataDate: "2026-06-30", projectStart: "2026-01-01" };

describe("synthetic schedule (benchmark data, SYNTHETIC)", () => {
  it("is deterministic and has the requested size", () => {
    const a = buildSyntheticSchedule(base);
    expect(a).toEqual(buildSyntheticSchedule(base));
    expect(a.activities.length).toBe(2000);
    expect(a.relationships.length).toBe(5000);
    expect(new Set(a.relationships.map((r) => `${r.pred}>${r.succ}`)).size).toBe(5000);
  });

  it("logic follows the planned dates: every predecessor is planned to finish before its successor starts", () => {
    const s = buildSyntheticSchedule(base);
    const byId = new Map(s.activities.map((x) => [String(x["Activity ID"]), x]));
    for (const r of s.relationships) {
      const p = byId.get(r.pred)!;
      const q = byId.get(r.succ)!;
      expect(String(p["Current Finish"]) < String(q["Current Start"]), `${r.pred} → ${r.succ}`).toBe(true);
    }
  });

  it("statuses are consistent with the data date", () => {
    const s = buildSyntheticSchedule(base);
    const statuses = new Set(s.activities.map((x) => x["Activity Status"]));
    expect(statuses).toEqual(new Set(["Completed", "In Progress", "Not Started"]));
    for (const x of s.activities) {
      if (x["Activity Status"] === "Completed") expect(String(x["Actual Finish"]) <= base.dataDate).toBe(true);
      if (x["Activity Status"] === "Not Started") expect(x["Actual Start"]).toBeNull();
    }
    expect(syntheticSpanDays(10_000)).toBe(1250);
  });
});
