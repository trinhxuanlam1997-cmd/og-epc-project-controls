import { describe, expect, it } from "vitest";
import { BadRequestError, parseImportRequest, parseNewProject } from "./request-validation";

const valid = {
  projectId: "00000000-0000-4000-8000-000000000001",
  dataDate: "2026-12-10",
  mode: "INITIAL_IMPORT",
  fileName: "file.xlsx",
  selections: [{ sheetName: "01_Activities", type: "ACTIVITIES", mapping: { activityId: 3, unknownField: 9 } }],
};

describe("parseImportRequest", () => {
  it("accepts a valid request and keeps only known fields", () => {
    const r = parseImportRequest(valid);
    expect(r.selections[0]!.mapping.activityId).toBe(3);
    expect(r.selections[0]!.mapping).not.toHaveProperty("unknownField");
    expect(r.selections[0]!.mapping.wbsCode).toBeNull();
  });

  it.each([
    [{ ...valid, mode: "DELETE_ALL" }, /import mode/],
    [{ ...valid, dataDate: "10/12/2026" }, /Data Date/],
    [{ ...valid, projectId: "1 or 1=1" }, /Project/],
    [{ ...valid, selections: [{ ...valid.selections[0], type: "USERS" }] }, /sheet type/],
    [{ ...valid, selections: [{ ...valid.selections[0], mapping: { activityId: -1 } }] }, /mapping/],
    [{ ...valid, fileName: "" }, /File name/],
  ])("rejects invalid input %#", (input, message) => {
    expect(() => parseImportRequest(input)).toThrow(BadRequestError);
    expect(() => parseImportRequest(input)).toThrow(message);
  });
});

describe("parseNewProject", () => {
  it("validates code and dates", () => {
    expect(parseNewProject({ code: "LSP-EPC", name: "LSP", startDate: "2026-01-01", plannedFinishDate: "2027-01-01" }).code).toBe("LSP-EPC");
    expect(() => parseNewProject({ code: "A B", name: "x", startDate: "2026-01-01", plannedFinishDate: "2027-01-01" })).toThrow(/code/);
    expect(() => parseNewProject({ code: "A", name: "x", startDate: "2027-01-01", plannedFinishDate: "2026-01-01" })).toThrow(/finish/);
  });
});
