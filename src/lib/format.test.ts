import { describe, expect, it } from "vitest";
import { formatDate, formatIndex, formatNumber, formatPercent, formatSignedNumber, formatSignedPercent } from "./format";

describe("format", () => {
  it("formats dates in DD-Mon-YY style", () => {
    expect(formatDate("2026-11-27")).toBe("27-Nov-26");
    expect(formatDate(null)).toBe("—");
  });

  it("formats percents", () => {
    expect(formatPercent(82.2802)).toBe("82.3%");
    expect(formatPercent(null)).toBe("—");
    expect(formatSignedPercent(1.25)).toBe("+1.3%");
    expect(formatSignedPercent(-3.74)).toBe("-3.7%");
    expect(formatSignedPercent(-0.01)).toBe("0.0%");
  });

  it("formats numbers and indices", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatSignedNumber(12)).toBe("+12");
    expect(formatSignedNumber(-5)).toBe("-5");
    expect(formatIndex(0.95652)).toBe("0.96");
    expect(formatIndex(null)).toBe("—");
  });
});
