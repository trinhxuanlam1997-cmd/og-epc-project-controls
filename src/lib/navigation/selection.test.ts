import { describe, expect, it } from "vitest";
import { resolveSelection, selectionQuery, type ProjectOption } from "./selection";

const options: ProjectOption[] = [
  { id: "p1", code: "P1", name: "One", reportingDates: ["2026-01-16", "2026-01-09"] },
  { id: "p2", code: "P2", name: "Two", reportingDates: ["2026-02-06"] },
];

describe("resolveSelection", () => {
  it("returns null without projects", () => {
    expect(resolveSelection([], "p1", "2026-01-16")).toBeNull();
  });

  it("defaults to first project and latest date", () => {
    expect(resolveSelection(options, undefined, undefined)).toEqual({ project: options[0], reportingDate: "2026-01-16" });
  });

  it("uses valid parameters", () => {
    expect(resolveSelection(options, "p1", "2026-01-09")?.reportingDate).toBe("2026-01-09");
    expect(resolveSelection(options, ["p2"], null)?.project.id).toBe("p2");
  });

  it("falls back for unknown project or unavailable/invalid date", () => {
    expect(resolveSelection(options, "nope", undefined)?.project.id).toBe("p1");
    expect(resolveSelection(options, "p1", "2026-01-10")?.reportingDate).toBe("2026-01-16");
    expect(resolveSelection(options, "p1", "garbage")?.reportingDate).toBe("2026-01-16");
  });
});

describe("selectionQuery", () => {
  it("encodes project and date", () => {
    expect(selectionQuery({ projectId: "p 1", reportingDate: "2026-01-16" })).toBe("?project=p+1&date=2026-01-16");
  });
});
