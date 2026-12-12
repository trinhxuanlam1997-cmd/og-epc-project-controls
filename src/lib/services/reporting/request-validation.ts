/** Validation of report requests and site-record inputs (before anything is written). */
import { isIsoDate } from "@/lib/domain/dates";
import type { ReportKind } from "@/lib/domain/reporting/periods";
import { BadRequestError } from "../import/request-validation";
import type { EquipmentInput, ReportDecision, SiteRecordInput } from "./report-service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Params = Record<string, unknown>;

const optUuid = (v: unknown, what: string): string | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequestError(`${what} is not a valid id.`);
  return v;
};
const reqDate = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !isIsoDate(v)) throw new BadRequestError(`${what} must be a date (YYYY-MM-DD).`);
  return v;
};
const optText = (v: unknown, what: string, max: number): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new BadRequestError(`${what} must be text.`);
  const t = v.trim();
  if (t.length > max) throw new BadRequestError(`${what} is limited to ${max} characters.`);
  return t || null;
};
const count = (v: unknown, what: string, { integer = true, max = 1_000_000 } = {}): number => {
  const n = v === null || v === undefined || v === "" ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max || (integer && !Number.isInteger(n))) throw new BadRequestError(`${what} must be ${integer ? "a whole number" : "a number"} between 0 and ${max}.`);
  return n;
};

export const REPORT_KINDS: readonly ReportKind[] = ["DAILY", "WEEKLY", "MONTHLY"];

export function parseReportKind(v: unknown): ReportKind {
  const k = typeof v === "string" ? v.toUpperCase() : "";
  if (!(REPORT_KINDS as readonly string[]).includes(k)) throw new BadRequestError("Report type must be DAILY, WEEKLY or MONTHLY.");
  return k as ReportKind;
}

export interface ParsedReportRequest {
  projectId: string;
  kind: ReportKind;
  dataDate: string;
  periodEnd: string;
  filter: { disciplineId: string | null; areaId: string | null; contractorId: string | null };
}

export function parseReportRequest(p: Params): ParsedReportRequest {
  const projectId = optUuid(p.projectId, "Project");
  if (!projectId) throw new BadRequestError("Project is required.");
  const dataDate = reqDate(p.dataDate, "Data date");
  const periodEnd = p.periodEnd === undefined || p.periodEnd === null || p.periodEnd === "" ? dataDate : reqDate(p.periodEnd, "Period end");
  if (periodEnd > dataDate) throw new BadRequestError("The reporting period cannot end after the data date: data after the data date is not confirmed.");
  return {
    projectId,
    kind: parseReportKind(p.kind),
    dataDate,
    periodEnd,
    filter: { disciplineId: optUuid(p.disciplineId, "Discipline"), areaId: optUuid(p.areaId, "Area"), contractorId: optUuid(p.contractorId, "Contractor") },
  };
}

export function parseDecision(v: unknown): ReportDecision {
  if (v === "REVIEW" || v === "APPROVE" || v === "REJECT") return v;
  throw new BadRequestError("Decision must be REVIEW, APPROVE or REJECT.");
}

export function parseSiteRecord(p: Params): SiteRecordInput {
  const lti = count(p.lti, "LTI", { max: 1000 });
  const recordable = count(p.recordable, "Recordable injuries", { max: 1000 });
  if (recordable < lti) throw new BadRequestError("Recordable injuries include the LTI: recordable must be ≥ LTI.");
  return {
    reportDate: reqDate(p.reportDate, "Date"),
    weather: optText(p.weather, "Weather", 200),
    manhoursWorked: count(p.manhoursWorked, "Manhours worked", { integer: false, max: 10_000_000 }),
    lti,
    recordable,
    firstAid: count(p.firstAid, "First aid cases", { max: 1000 }),
    nearMiss: count(p.nearMiss, "Near misses", { max: 1000 }),
    observations: count(p.observations, "HSE observations", { max: 100_000 }),
    toolboxTalks: count(p.toolboxTalks, "Toolbox talks", { max: 10_000 }),
    permits: count(p.permits, "Permits issued", { max: 10_000 }),
    hseRemarks: optText(p.hseRemarks, "HSE remarks", 2000),
    siteRemarks: optText(p.siteRemarks, "Site remarks", 2000),
  };
}

export function parseEquipment(p: Params): EquipmentInput {
  const type = optText(p.type, "Equipment type", 120);
  if (!type) throw new BadRequestError("Equipment type is required.");
  const onSite = count(p.onSite, "Units on site", { max: 10_000 });
  const working = count(p.working, "Units working", { max: 10_000 });
  const breakdown = count(p.breakdown, "Units under breakdown", { max: 10_000 });
  if (working + breakdown > onSite) throw new BadRequestError("Working + breakdown units cannot exceed the units on site.");
  return {
    id: optUuid(p.id, "Equipment line"),
    reportDate: reqDate(p.reportDate, "Date"),
    type,
    description: optText(p.description, "Description", 200),
    contractorId: optUuid(p.contractorId, "Contractor"),
    planned: count(p.planned, "Units planned", { max: 10_000 }),
    onSite,
    working,
    breakdown,
    hours: p.hours === null || p.hours === undefined || p.hours === "" ? null : count(p.hours, "Working hours", { integer: false, max: 100_000 }),
    remarks: optText(p.remarks, "Remarks", 1000),
  };
}

export function parseLogo(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v)) throw new BadRequestError("The logo must be a PNG or JPEG image.");
  if (v.length > 400_000) throw new BadRequestError("The logo is too large (at most about 290 KB).");
  return v;
}
