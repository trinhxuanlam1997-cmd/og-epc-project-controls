import { describe, expect, it } from "vitest";
import type { Milestone } from "@/lib/types/project";
import { countDelayedMilestones, snapshotMilestone } from "./milestones";

const ms = (baselineDate: string, currentDate: string): Milestone => ({
  id: "M1",
  name: "Test Milestone",
  phase: "CONSTRUCTION",
  baselineDate,
  currentDate,
});

describe("milestones", () => {
  it("marks achieved milestones on time or late", () => {
    expect(snapshotMilestone(ms("2026-01-10", "2026-01-08"), "2026-01-15").status).toBe("Achieved");
    const late = snapshotMilestone(ms("2026-01-10", "2026-01-12"), "2026-01-15");
    expect(late.status).toBe("Achieved Late");
    expect(late.actualDate).toBe("2026-01-12");
    expect(late.forecastDate).toBeNull();
    expect(late.varianceDays).toBe(2);
  });

  it("marks open milestones with forecast slippage as delayed", () => {
    const s = snapshotMilestone(ms("2026-02-10", "2026-02-20"), "2026-01-15");
    expect(s.status).toBe("Delayed");
    expect(s.forecastDate).toBe("2026-02-20");
  });

  it("marks open milestones past baseline as delayed", () => {
    expect(snapshotMilestone(ms("2026-01-10", "2026-01-10"), "2026-01-09").status).toBe("On Track");
    expect(snapshotMilestone(ms("2026-01-10", "2026-01-20"), "2026-01-15").status).toBe("Delayed");
  });

  it("marks open milestones forecast on or before baseline as on track", () => {
    expect(snapshotMilestone(ms("2026-02-10", "2026-02-05"), "2026-01-15").status).toBe("On Track");
  });

  it("counts delayed milestones", () => {
    const list = [ms("2026-02-10", "2026-02-20"), ms("2026-02-10", "2026-02-01"), ms("2026-01-01", "2026-01-05")];
    expect(countDelayedMilestones(list, "2026-01-15")).toBe(1);
  });
});
