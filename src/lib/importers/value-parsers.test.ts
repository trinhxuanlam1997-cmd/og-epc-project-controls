import { describe, expect, it } from "vitest";
import { excelSerialToIso, makeIsoDate, parseCell, parseDateText } from "./value-parsers";

const cell = (value: string | number | boolean | Date | null, numFmt?: string) => ({ value, numFmt });

describe("dates", () => {
  it("accepts Excel date cells (UTC midnight)", () => {
    expect(parseCell("date", cell(new Date(Date.UTC(2026, 9, 1))))).toEqual({ ok: true, value: "2026-10-01" });
  });

  it("accepts ISO and P6 text formats, ignoring the actual (A) and constraint (*) markers", () => {
    expect(parseDateText("2026-10-01")).toEqual({ ok: true, value: "2026-10-01" });
    expect(parseDateText("2026-10-01 08:00")).toEqual({ ok: true, value: "2026-10-01" });
    expect(parseDateText("01-Oct-26")).toEqual({ ok: true, value: "2026-10-01" });
    expect(parseDateText("01-Oct-26 A")).toEqual({ ok: true, value: "2026-10-01" });
    expect(parseDateText("15-Dec-2026*")).toEqual({ ok: true, value: "2026-12-15" });
    expect(parseDateText("1 Sep 2026")).toEqual({ ok: true, value: "2026-09-01" });
  });

  it("rejects ambiguous regional formats and impossible dates", () => {
    const amb = parseDateText("10/01/2026");
    expect(amb.ok).toBe(false);
    expect(!amb.ok && amb.error).toMatch(/ambiguous/);
    expect(parseDateText("2026-02-30").ok).toBe(false);
    expect(parseDateText("31-Apr-26").ok).toBe(false);
    expect(parseDateText("next week").ok).toBe(false);
  });

  it("reads plain numbers as Excel serial dates with a notice", () => {
    const r = parseCell("date", cell(46296));
    expect(r).toMatchObject({ ok: true, value: "2026-10-01" });
    expect(r.ok && r.notice).toMatch(/serial/);
    expect(parseCell("date", cell(12)).ok).toBe(false);
  });

  it("validates calendar dates", () => {
    expect(makeIsoDate(2028, 2, 29)).toBe("2028-02-29");
    expect(makeIsoDate(2027, 2, 29)).toBeNull();
    expect(excelSerialToIso(45658)).toBe("2025-01-01");
  });
});

describe("numbers and percentages", () => {
  it("parses numbers, thousands separators and P6 day suffixes", () => {
    expect(parseCell("number", cell(12.5))).toEqual({ ok: true, value: 12.5 });
    expect(parseCell("number", cell("1,250.5"))).toEqual({ ok: true, value: 1250.5 });
    expect(parseCell("number", cell("10d"))).toEqual({ ok: true, value: 10 });
    expect(parseCell("number", cell("-5"))).toEqual({ ok: true, value: -5 });
    expect(parseCell("number", cell("ten")).ok).toBe(false);
  });

  it("keeps percentages as 0–100 numbers and converts percent-formatted fractions with a notice", () => {
    expect(parseCell("percent", cell(35))).toEqual({ ok: true, value: 35 });
    expect(parseCell("percent", cell("35%"))).toEqual({ ok: true, value: 35 });
    const fraction = parseCell("percent", cell(0.35, "0%"));
    expect(fraction).toMatchObject({ ok: true, value: 35 });
    expect(fraction.ok && fraction.notice).toMatch(/percentage/);
    // Out-of-range values are returned as read; range is a validation rule.
    expect(parseCell("percent", cell(120))).toEqual({ ok: true, value: 120 });
  });

  it("checks whole numbers", () => {
    expect(parseCell("integer", cell(2))).toEqual({ ok: true, value: 2 });
    expect(parseCell("integer", cell(2.5)).ok).toBe(false);
  });
});

describe("enumerations and booleans", () => {
  it("maps activity status and type labels, including P6 codes", () => {
    expect(parseCell("activityStatus", cell("In Progress"))).toEqual({ ok: true, value: "IN_PROGRESS" });
    expect(parseCell("activityStatus", cell("TK_Complete"))).toEqual({ ok: true, value: "COMPLETED" });
    expect(parseCell("activityStatus", cell("Late")).ok).toBe(false);
    expect(parseCell("activityType", cell("Task Dependent"))).toEqual({ ok: true, value: "TASK_DEPENDENT" });
    expect(parseCell("activityType", cell("TT_FinMile"))).toEqual({ ok: true, value: "FINISH_MILESTONE" });
    expect(parseCell("activityType", cell("Milestone")).ok).toBe(false);
  });

  it("maps relationship types", () => {
    expect(parseCell("relationshipType", cell("fs"))).toEqual({ ok: true, value: "FS" });
    expect(parseCell("relationshipType", cell("PR_SS"))).toEqual({ ok: true, value: "SS" });
    expect(parseCell("relationshipType", cell("Start to Finish"))).toEqual({ ok: true, value: "SF" });
    expect(parseCell("relationshipType", cell("XX")).ok).toBe(false);
  });

  it("maps booleans", () => {
    expect(parseCell("boolean", cell("Yes"))).toEqual({ ok: true, value: true });
    expect(parseCell("boolean", cell("false"))).toEqual({ ok: true, value: false });
    expect(parseCell("boolean", cell("maybe")).ok).toBe(false);
  });

  it("reports Excel error cells", () => {
    expect(parseCell("number", { value: null, error: "#REF!" })).toMatchObject({ ok: false });
  });

  it("turns numeric IDs into text", () => {
    expect(parseCell("text", cell(1000))).toEqual({ ok: true, value: "1000" });
  });
});
