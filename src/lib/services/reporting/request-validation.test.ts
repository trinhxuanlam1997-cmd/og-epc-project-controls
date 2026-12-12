import { describe, expect, it } from "vitest";
import { parseDecision, parseEquipment, parseLogo, parseReportRequest, parseSiteRecord } from "./request-validation";

const P = "11111111-1111-4111-8111-111111111111";

describe("report request validation", () => {
  it("defaults the period end to the data date and rejects a period after it", () => {
    expect(parseReportRequest({ projectId: P, kind: "weekly", dataDate: "2026-11-27" })).toEqual({ projectId: P, kind: "WEEKLY", dataDate: "2026-11-27", periodEnd: "2026-11-27", filter: { disciplineId: null, areaId: null, contractorId: null } });
    expect(parseReportRequest({ projectId: P, kind: "DAILY", dataDate: "2026-11-27", periodEnd: "2026-11-25", areaId: P }).filter.areaId).toBe(P);
    expect(() => parseReportRequest({ projectId: P, kind: "DAILY", dataDate: "2026-11-27", periodEnd: "2026-11-28" })).toThrow(/after the data date/);
    expect(() => parseReportRequest({ projectId: P, kind: "YEARLY", dataDate: "2026-11-27" })).toThrow(/DAILY, WEEKLY or MONTHLY/);
    expect(() => parseReportRequest({ projectId: "x", kind: "DAILY", dataDate: "2026-11-27" })).toThrow(/Project/);
    expect(() => parseReportRequest({ projectId: P, kind: "DAILY", dataDate: "27/11/2026" })).toThrow(/Data date/);
    expect(parseDecision("APPROVE")).toBe("APPROVE");
    expect(() => parseDecision("ISSUE")).toThrow();
  });

  it("site record: counts, recordable ≥ LTI", () => {
    const r = parseSiteRecord({ reportDate: "2026-11-27", manhoursWorked: "8640.5", lti: 0, recordable: 1, nearMiss: 2, weather: " Sunny " });
    expect(r).toMatchObject({ manhoursWorked: 8640.5, recordable: 1, nearMiss: 2, firstAid: 0, weather: "Sunny" });
    expect(() => parseSiteRecord({ reportDate: "2026-11-27", lti: 1, recordable: 0 })).toThrow(/recordable must be ≥ LTI/);
    expect(() => parseSiteRecord({ reportDate: "2026-11-27", nearMiss: 1.5 })).toThrow(/whole number/);
    expect(() => parseSiteRecord({ reportDate: "2026-11-27", manhoursWorked: -1 })).toThrow(/Manhours/);
  });

  it("equipment: working + breakdown ≤ on site; logo format", () => {
    expect(parseEquipment({ reportDate: "2026-11-27", type: "Mobile crane", planned: 3, onSite: 3, working: 2, breakdown: 1, hours: "18" })).toMatchObject({ onSite: 3, hours: 18, id: null });
    expect(() => parseEquipment({ reportDate: "2026-11-27", type: "Crane", onSite: 2, working: 2, breakdown: 1 })).toThrow(/cannot exceed/);
    expect(() => parseEquipment({ reportDate: "2026-11-27", type: " " })).toThrow(/type is required/);
    expect(parseLogo("data:image/png;base64,iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(parseLogo("")).toBeNull();
    expect(() => parseLogo("data:image/svg+xml;base64,PHN2Zz4=")).toThrow(/PNG or JPEG/);
  });
});
