import { describe, expect, it } from "vitest";
import { actionTiming, assessmentAt, riskMatrix, riskRating, riskScore, riskSnapshot, riskTrend, scoreChange, type RiskReviewInput } from "./risk-register";

const rv = (reviewDate: string, probability: number, impact: number, status: RiskReviewInput["status"] = "OPEN", o: Partial<RiskReviewInput> = {}): RiskReviewInput => ({
  reviewDate,
  recordedAt: `${reviewDate}T08:00:00Z`,
  probability,
  impact,
  status,
  scheduleImpactDays: null,
  costImpact: null,
  ...o,
});

describe("5×5 rating", () => {
  it("score = probability × impact; bands Low 1–4, Medium 5–9, High 10–16, Extreme 20–25", () => {
    expect(riskScore(4, 5)).toBe(20);
    expect([1, 4, 5, 9, 10, 16, 20, 25].map(riskRating)).toEqual(["LOW", "LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH", "EXTREME", "EXTREME"]);
    // Every product of the 5×5 grid has a band.
    for (let p = 1; p <= 5; p++) for (let i = 1; i <= 5; i++) expect(riskRating(riskScore(p, i))).toBeTruthy();
  });

  it("rejects values outside the scale", () => {
    expect(() => riskScore(0, 3)).toThrow();
    expect(() => riskScore(3, 6)).toThrow();
    expect(() => riskScore(2.5, 3)).toThrow();
    expect(() => riskRating(26)).toThrow();
  });
});

describe("assessment at a date", () => {
  const reviews = [rv("2026-01-10", 2, 3), rv("2026-03-01", 4, 4, "MITIGATING"), rv("2026-03-01", 4, 5, "MITIGATING", { recordedAt: "2026-03-01T09:00:00Z" }), rv("2026-06-01", 1, 2, "CLOSED")];

  it("latest review on or before the date; same day = last recorded; none before the first review", () => {
    expect(assessmentAt(reviews, "2026-01-09")).toBeNull();
    expect(assessmentAt(reviews, "2026-02-01")).toMatchObject({ score: 6, rating: "MEDIUM", status: "OPEN" });
    expect(assessmentAt(reviews, "2026-03-01")).toMatchObject({ probability: 4, impact: 5, score: 20, rating: "EXTREME" });
    expect(assessmentAt(reviews, "2026-12-31")).toMatchObject({ status: "CLOSED", reviewDate: "2026-06-01" });
  });

  it("score change against the previous review date", () => {
    expect(scoreChange(reviews, "2026-02-01")).toBeNull();
    expect(scoreChange(reviews, "2026-04-01")).toBe(14);
    expect(scoreChange(reviews, "2026-12-31")).toBe(-18);
  });
});

describe("matrix, snapshot and trend", () => {
  const risks = [
    { identifiedDate: "2026-01-10", reviews: [rv("2026-01-10", 4, 4, "OPEN", { scheduleImpactDays: 30 }), rv("2026-05-01", 2, 4, "MITIGATING", { scheduleImpactDays: 20 })] },
    { identifiedDate: "2026-02-01", reviews: [rv("2026-02-01", 5, 5, "OPEN", { scheduleImpactDays: 10 })] },
    { identifiedDate: "2026-02-15", reviews: [rv("2026-02-15", 3, 3), rv("2026-04-01", 3, 3, "CLOSED")] },
    { identifiedDate: "2026-03-01", reviews: [rv("2026-03-01", 2, 2, "OCCURRED")] },
    { identifiedDate: "2026-07-01", reviews: [rv("2026-07-01", 1, 1)] }, // after the date
    { identifiedDate: "2026-01-01", reviews: [] }, // never assessed
  ];

  it("matrix places active risks only (P row × I column)", () => {
    const m = riskMatrix(risks, "2026-06-01");
    expect(m[1]![3]).toBe(1); // P2 × I4
    expect(m[4]![4]).toBe(1); // P5 × I5
    expect(m.flat().reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("snapshot counts ratings, occurred and closed; exposure and expected delay", () => {
    expect(riskSnapshot(risks, "2026-06-01")).toEqual({ date: "2026-06-01", low: 0, medium: 1, high: 0, extreme: 1, occurred: 1, closed: 1, exposure: 33, expectedDelayDays: 15 }); // P2×I4 = 8 (Medium); 30 % × 20 + 90 % × 10
    expect(riskSnapshot(risks, "2026-03-05")).toMatchObject({ high: 1, extreme: 1, medium: 1, occurred: 1, closed: 0, expectedDelayDays: 30 }); // 70 % × 30 + 90 % × 10
  });

  it("trend over period ends up to the data date, ascending", () => {
    const t = riskTrend(risks, ["2026-06-01", "2026-01-31", "2026-12-31"], "2026-06-30");
    expect(t.map((p) => p.date)).toEqual(["2026-01-31", "2026-06-01"]);
    expect(t[0]).toMatchObject({ high: 1, exposure: 16 });
  });
});

describe("mitigation actions", () => {
  it("overdue, due soon, on track, done, cancelled", () => {
    expect(actionTiming({ status: "OPEN", dueDate: "2026-11-01", completedDate: null }, "2026-11-27")).toBe("OVERDUE");
    expect(actionTiming({ status: "IN_PROGRESS", dueDate: "2026-12-05", completedDate: null }, "2026-11-27")).toBe("DUE_SOON");
    expect(actionTiming({ status: "OPEN", dueDate: "2026-11-27", completedDate: null }, "2026-11-27")).toBe("DUE_SOON");
    expect(actionTiming({ status: "OPEN", dueDate: "2027-01-30", completedDate: null }, "2026-11-27")).toBe("ON_TRACK");
    expect(actionTiming({ status: "DONE", dueDate: "2026-11-01", completedDate: "2026-11-02" }, "2026-11-27")).toBe("DONE");
    expect(actionTiming({ status: "CANCELLED", dueDate: "2026-11-01", completedDate: "2026-11-02" }, "2026-11-27")).toBe("CANCELLED");
  });
});
