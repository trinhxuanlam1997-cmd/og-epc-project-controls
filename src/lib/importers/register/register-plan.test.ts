import { describe, expect, it } from "vitest";
import { d, sheet } from "../__tests__/helpers";
import type { WorkbookData } from "../excel-reader";
import { buildRegisterPlan, type RegisterState } from "./register-plan";
import { defaultRegisterSelections, inspectRegisterWorkbook, parseRegisterSheets } from "./register-pipeline";
import { REGISTER_SHEET_DEFS } from "./register-sheets";

const DD = "2026-11-27";

function state(): RegisterState {
  return {
    dataDate: DD,
    activities: new Map([["A100-PIP", { id: "act-1" }]]),
    disciplines: [{ id: "disc-p", code: "PIP", name: "Piping" }],
    areas: [{ id: "area-1", code: "A100" }],
    contractors: [{ id: "sub-1", code: "SC1", name: "Alpha Piping" }],
    quantities: new Map([["Q-1", { id: "q-1", planned: 100, byDate: new Map([["2026-11-20", 30]]) }]]),
    manpowerKeys: new Set(["2026-11-20|disc-p|area-1|"]),
    siteRecords: new Map([["2026-11-20", "CONFIRMED"], ["2026-11-21", "DRAFT"]]),
    equipmentKeys: new Set(),
    materials: new Map([
      [
        "MAT-1",
        {
          id: "m-1",
          required: 10,
          movements: [
            { id: "t-1", kind: "RECEIPT", date: "2026-11-01", quantity: 6, reversesId: null, reference: "MRR-1" },
            { id: "t-2", kind: "ISSUE", date: "2026-11-05", quantity: 4, reversesId: null, reference: null },
          ],
        },
      ],
    ]),
    risks: new Map([["RSK-001", { id: "r-1", probability: 3, impact: 4, status: "OPEN", scheduleImpactDays: 10, costImpact: null, identifiedDate: "2026-01-10", lastReviewDate: "2026-10-01" }]]),
  };
}

function plan(workbook: WorkbookData, s: RegisterState = state()) {
  const info = inspectRegisterWorkbook(workbook);
  const parsed = parseRegisterSheets(workbook, defaultRegisterSelections(info));
  return buildRegisterPlan({ state: s, sheets: parsed.sheets, parseIssues: parsed.issues });
}

const labels = (t: keyof typeof REGISTER_SHEET_DEFS) => REGISTER_SHEET_DEFS[t].fields.map((f) => f.label);
const codes = (r: ReturnType<typeof plan>, severity = "ERROR") => r.issues.filter((i) => i.severity === severity).map((i) => `${i.row}:${i.code}`);

describe("sheet detection", () => {
  it("detects the template sheets by name and headers; ignores other tabs", () => {
    const wb: WorkbookData = {
      sheets: [
        sheet("README", ["Note"], [["x"]]),
        sheet("R1_Quantities", labels("QUANTITY_PROGRESS"), []),
        sheet("Risks", labels("RISKS"), []),
        sheet("Sheet9", ["Material Code", "Movement", "Date", "Quantity"], []),
      ],
    };
    expect(inspectRegisterWorkbook(wb).map((s) => s.detectedType)).toEqual([null, "QUANTITY_PROGRESS", "RISKS", "MATERIAL_MOVEMENTS"]);
  });
});

describe("quantities and manpower", () => {
  it("replaces an existing day with a WARNING, refuses dates after the data date, unknown items and > 150 %", () => {
    const r = plan({
      sheets: [
        sheet("R1_Quantities", ["Quantity Code", "Report Date", "Quantity Installed", "Actual Manhours"], [
          ["Q-1", d("2026-11-20"), 35, 80], // replaces 30
          ["Q-1", d("2026-11-28"), 5, null], // after DD
          ["Q-9", d("2026-11-21"), 5, null], // unknown
          ["Q-1", d("2026-11-22"), 120, null], // 35 + 120 > 150
        ]),
      ],
    });
    expect(r.issues.find((i) => i.code === "RECORD_REPLACED")?.message).toContain("30 → 35");
    expect(codes(r)).toEqual(["3:DATE_AFTER_DATA_DATE", "4:UNKNOWN_CODE", "5:QUANTITY_OVER_150"]);
    expect(r.canCommit).toBe(false);
  });

  it("manpower: code or name of discipline (name = WARNING), actual after the data date refused, plan after it allowed", () => {
    const r = plan({
      sheets: [
        sheet("R2_Manpower", ["Report Date", "Discipline", "Area", "Contractor", "Planned Manpower", "Actual Manpower"], [
          [d("2026-11-20"), "PIP", "A100", null, 40, 38], // update
          [d("2026-11-21"), "Piping", null, "SC1", 20, 22], // insert, name converted
          [d("2026-12-05"), "PIP", null, null, 25, null], // future plan: OK
          [d("2026-12-05"), "PIP", "A100", null, 25, 20], // actual after DD
          [d("2026-11-21"), "CIV", null, null, 5, 5], // unknown discipline
        ]),
      ],
    });
    expect(codes(r)).toEqual(["5:DATE_AFTER_DATA_DATE", "6:UNKNOWN_CODE"]);
    expect(codes(r, "WARNING")).toEqual(["3:VALUE_CONVERTED"]);
    expect(r.sheets[0]).toMatchObject({ inserts: 2, updates: 1, errorRows: 2 });
  });
});

describe("site records and equipment", () => {
  it("a CONFIRMED day cannot be changed; blank counts are 0 with a WARNING; working + breakdown ≤ on site", () => {
    const r = plan({
      sheets: [
        sheet("R3_Site_Records", ["Report Date", "Manhours Worked", "LTI", "Near Misses"], [
          [d("2026-11-20"), 1000, 0, 0],
          [d("2026-11-21"), 1100, 0, 1],
          [d("2026-11-22"), 900, null, null],
        ]),
        sheet("R4_Equipment", ["Report Date", "Equipment Type", "Planned Units", "Units On Site", "Units Working", "Units Breakdown"], [
          [d("2026-11-20"), "Crane 50t", 2, 2, 2, 0],
          [d("2026-11-22"), "Crane 50t", 2, 2, 2, 1],
          [d("2026-11-22"), "Welding machine", 10, 9, 8, null],
        ]),
      ],
    });
    expect(codes(r)).toEqual(["2:SITE_DAY_CONFIRMED", "2:SITE_DAY_CONFIRMED", "3:INVALID_VALUE"]);
    const site = r.sheets.find((s) => s.type === "SITE_RECORDS")!;
    expect(site).toMatchObject({ inserts: 1, updates: 1, errorRows: 1 });
    expect(r.issues.filter((i) => i.code === "DEFAULT_APPLIED").length).toBeGreaterThanOrEqual(3);
    expect(r.ops.find((o) => o.type === "SITE_RECORDS" && o.reportDate === "2026-11-22")).toMatchObject({ lti: 0, nearMiss: 0, firstAid: 0 });
  });
});

describe("materials", () => {
  const items = ["Material Code", "Description", "Activity ID", "Category", "UOM", "Required Quantity", "Need Date", "ETA"];
  const moves = ["Material Code", "Movement", "Date", "Quantity", "Reference"];

  it("creates items (labels converted with WARNING) and checks activity, category, unit and the required-quantity floor", () => {
    const r = plan({
      sheets: [
        sheet("R5_Material_Items", items, [
          ["MAT-2", "Gate valves", "A100-PIP", "Valves", "NOS", 20, d("2026-12-15"), d("2026-12-01")],
          ["MAT-3", "Bolts", "A999", "FLANGE_BOLTING", "SET", 5, null, null],
          ["MAT-4", "Paint", "A100-PIP", "PAINT", "L", 5, null, null],
          ["MAT-1", "Pipe", "A100-PIP", "PIPE", "METER", 3, null, null], // received 6 > 3 × 1.5
        ]),
      ],
    });
    expect(codes(r)).toEqual(["3:UNKNOWN_CODE", "4:INVALID_VALUE", "4:INVALID_VALUE", "5:INVALID_VALUE"]);
    expect(codes(r, "WARNING")).toContain("2:VALUE_CONVERTED");
    expect(r.ops).toHaveLength(1);
  });

  it("movements: balance checked in date order with the file's items; duplicates of recorded movements refused", () => {
    const r = plan({
      sheets: [
        sheet("R5_Material_Items", items, [["MAT-2", "Gate valves", "A100-PIP", "VALVE", "NOS", 20, null, null]]),
        sheet("R6_Material_Movements", moves, [
          ["MAT-2", "ISSUE", d("2026-11-10"), 5, null], // issued before its receipt (row 3)
          ["MAT-2", "Receipt", d("2026-11-09"), 10, "MRR-9"], // OK, label converted
          ["MAT-2", "RECEIPT", d("2026-11-11"), 25, null], // 35 > 30 (150 %)
          ["MAT-1", "RECEIPT", d("2026-11-01"), 6, "MRR-1"], // already recorded
          ["MAT-1", "ISSUE", d("2026-11-06"), 3, null], // in store 2 → refused
          ["MAT-1", "RETURN", d("2026-11-06"), 1, null], // OK
          ["MAT-9", "RECEIPT", d("2026-11-06"), 1, null], // unknown
          ["MAT-1", "RECEIPT", d("2026-11-30"), 1, null], // after DD
        ]),
      ],
    });
    expect(codes(r).sort()).toEqual(["4:MATERIAL_BALANCE", "5:DUPLICATE_MOVEMENT", "6:MATERIAL_BALANCE", "8:UNKNOWN_CODE", "9:DATE_AFTER_DATA_DATE"].sort());
    const kinds = r.ops.filter((o) => o.type === "MATERIAL_MOVEMENTS").map((o) => (o.type === "MATERIAL_MOVEMENTS" ? `${o.materialCode}:${o.kind}:${o.quantity}` : ""));
    expect(kinds).toEqual(["MAT-2:ISSUE:5", "MAT-2:RECEIPT:10", "MAT-1:RETURN:1"]);
    expect(r.sheets.find((s) => s.type === "MATERIAL_MOVEMENTS")).toMatchObject({ inserts: 3, errorRows: 5 });
  });
});

describe("risks", () => {
  const headers = ["Risk ID", "Title", "Probability (1-5)", "Impact (1-5)", "Status", "Identified Date", "Closed Date", "Schedule Impact (d)", "Review Date"];
  it("new risk and changed assessment add a review (dated at the data date when blank, WARNING); unchanged does not", () => {
    const r = plan({
      sheets: [
        sheet("R7_Risks", headers, [
          ["RSK-001", "Late vendor", 3, 4, "Open", d("2026-01-10"), null, 10, null], // unchanged
          ["RSK-002", "Weather", 2, 3, "OPEN", d("2026-11-01"), null, null, null], // new
        ]),
      ],
    });
    expect(r.canCommit).toBe(true);
    const ops = r.ops.filter((o) => o.type === "RISKS");
    expect(ops.map((o) => (o.type === "RISKS" ? [o.code, o.review?.date ?? null] : null))).toEqual([["RSK-001", null], ["RSK-002", DD]]);
    expect(codes(r, "WARNING")).toEqual(["3:DEFAULT_APPLIED"]);
  });

  it("validates the scale, closure, review order and dates", () => {
    const r = plan({
      sheets: [
        sheet("R7_Risks", headers, [
          ["RSK-001", "Late vendor", 5, 4, "OPEN", d("2026-01-10"), null, 10, d("2026-09-01")], // before last review
          ["RSK-003", "x", 6, 2, "OPEN", d("2026-11-01"), null, null, null],
          ["RSK-004", "y", 2, 2, "CLOSED", d("2026-11-01"), null, null, null],
          ["RSK-005", "z", 2, 2, "OPEN", d("2026-12-01"), null, null, null],
          ["RSK-003", "dup", 1, 1, "OPEN", d("2026-11-01"), null, null, null],
        ]),
      ],
    });
    expect(codes(r)).toEqual(["2:INVALID_DATE_ORDER", "3:INVALID_VALUE", "4:REQUIRED_FIELD_BLANK", "5:DATE_AFTER_DATA_DATE", "6:DUPLICATE_KEY"]);
  });
});
