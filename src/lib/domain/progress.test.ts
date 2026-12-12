import { describe, expect, it } from "vitest";
import {
  clampPercent,
  linearPercentAt,
  progressPerformanceIndex,
  scheduleVariance,
  weightedPercent,
} from "./progress";

describe("clampPercent", () => {
  it("bounds values to 0–100 and maps NaN to 0", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(105)).toBe(100);
    expect(clampPercent(42.5)).toBe(42.5);
    expect(clampPercent(Number.NaN)).toBe(0);
  });
});

describe("linearPercentAt", () => {
  it("is 0 before/at start and 100 at/after finish", () => {
    expect(linearPercentAt("2026-01-01", "2026-01-11", "2025-12-31")).toBe(0);
    expect(linearPercentAt("2026-01-01", "2026-01-11", "2026-01-01")).toBe(0);
    expect(linearPercentAt("2026-01-01", "2026-01-11", "2026-01-11")).toBe(100);
    expect(linearPercentAt("2026-01-01", "2026-01-11", "2026-02-01")).toBe(100);
  });

  it("interpolates linearly in between", () => {
    expect(linearPercentAt("2026-01-01", "2026-01-11", "2026-01-06")).toBe(50);
  });

  it("treats zero-duration items as complete on the finish date", () => {
    expect(linearPercentAt("2026-01-05", "2026-01-05", "2026-01-04")).toBe(0);
    expect(linearPercentAt("2026-01-05", "2026-01-05", "2026-01-05")).toBe(100);
  });

  it("rejects finish before start", () => {
    expect(() => linearPercentAt("2026-01-10", "2026-01-01", "2026-01-05")).toThrow();
  });
});

describe("weightedPercent", () => {
  it("weights percent by weight", () => {
    expect(
      weightedPercent([
        { weight: 300, percent: 100 },
        { weight: 100, percent: 0 },
      ]),
    ).toBe(75);
  });

  it("returns 0 for empty or zero-weight input", () => {
    expect(weightedPercent([])).toBe(0);
    expect(weightedPercent([{ weight: 0, percent: 50 }])).toBe(0);
  });

  it("clamps out-of-range percents and rejects negative weights", () => {
    expect(weightedPercent([{ weight: 1, percent: 150 }])).toBe(100);
    expect(() => weightedPercent([{ weight: -1, percent: 10 }])).toThrow();
  });
});

describe("schedule variance and PPI", () => {
  it("computes variance as actual minus planned", () => {
    expect(scheduleVariance(40, 36)).toBe(-4);
    expect(scheduleVariance(40, 45)).toBe(5);
  });

  it("computes PPI as actual over planned", () => {
    expect(progressPerformanceIndex(40, 36)).toBeCloseTo(0.9);
    expect(progressPerformanceIndex(0, 10)).toBeNull();
  });
});
