/**
 * Validation and plan of a "Site & register data" import (pure: no I/O). The rules are those of
 * manual entry, applied to every row before anything is written:
 * - nothing dated after the project data date (manpower: actual only; material need date / ETA and
 *   risk target date may be in the future);
 * - quantities: one record per item and day (an existing day is replaced, WARNING), cumulative ≤ 150 %
 *   of the planned quantity;
 * - daily site records / equipment: a CONFIRMED day cannot be changed; new records are DRAFT;
 * - material movements are appended (never edit or delete; corrections are reversals in the app):
 *   the running balance must stay consistent and receipts ≤ 150 % of the required quantity; a
 *   movement already recorded (same item, movement, date, quantity and reference) is refused;
 * - risks: 5×5 scale, closed ⇔ closed date; a change of assessment adds a dated review.
 * Every default or conversion is reported as a WARNING. Codes must exist (or, for materials, be
 * created by the Material Items sheet of the same file).
 */
import { compareDates } from "@/lib/domain/dates";
import { movementError, MAX_RECEIPT_FACTOR, materialBalance, type MaterialMovement } from "@/lib/domain/materials/material-readiness";
import type { MaterialCategory, MaterialTransactionKind, MaterialUom, RiskStatus } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";
import type { ImportIssue, ParsedRow, ParsedValue } from "../import-types";
import type { ParsedSheet } from "../parse-sheet";
import { REGISTER_SHEET_DEFS, REGISTER_SHEET_ORDER, type RegisterSheetType } from "./register-sheets";

// ---------------------------------------------------------------------------------------------
// Existing state of the project (loaded by the service)
// ---------------------------------------------------------------------------------------------
export interface RegisterState {
  dataDate: IsoDate | null;
  activities: ReadonlyMap<string, { id: string }>;
  disciplines: ReadonlyArray<{ id: string; code: string; name: string }>;
  areas: ReadonlyArray<{ id: string; code: string }>;
  contractors: ReadonlyArray<{ id: string; code: string; name: string }>;
  /** Quantity items by code: planned quantity and recorded quantity per day. */
  quantities: ReadonlyMap<string, { id: string; planned: number; byDate: ReadonlyMap<IsoDate, number> }>;
  /** Keys "date|disciplineId|areaId|contractorId" of DIRECT manpower records. */
  manpowerKeys: ReadonlySet<string>;
  siteRecords: ReadonlyMap<IsoDate, "DRAFT" | "CONFIRMED">;
  /** Keys "date|lower(type)|contractorId" of equipment lines. */
  equipmentKeys: ReadonlySet<string>;
  materials: ReadonlyMap<string, { id: string; required: number; movements: ReadonlyArray<MaterialMovement & { reference: string | null }> }>;
  risks: ReadonlyMap<
    string,
    { id: string; probability: number; impact: number; status: RiskStatus; scheduleImpactDays: number | null; costImpact: number | null; identifiedDate: IsoDate; lastReviewDate: IsoDate | null }
  >;
}

// ---------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------
export type RegisterAction = "INSERT" | "UPDATE" | "SKIPPED";

export type RegisterOp =
  | { type: "QUANTITY_PROGRESS"; quantityId: string; reportDate: IsoDate; quantity: number; manhours: number | null; remarks: string | null }
  | {
      type: "MANPOWER";
      reportDate: IsoDate;
      disciplineId: string;
      areaId: string | null;
      contractorId: string | null;
      planned: number;
      actual: number | null;
      required: number | null;
      overtimeHours: number | null;
      remarks: string | null;
    }
  | {
      type: "SITE_RECORDS";
      reportDate: IsoDate;
      weather: string | null;
      manhoursWorked: number;
      lti: number;
      recordable: number;
      firstAid: number;
      nearMiss: number;
      observations: number;
      toolboxTalks: number;
      permits: number;
      hseRemarks: string | null;
      siteRemarks: string | null;
    }
  | {
      type: "EQUIPMENT";
      reportDate: IsoDate;
      equipmentType: string;
      description: string | null;
      contractorId: string | null;
      planned: number;
      onSite: number;
      working: number;
      breakdown: number;
      hours: number | null;
      remarks: string | null;
    }
  | {
      type: "MATERIAL_ITEMS";
      existingId: string | null;
      code: string;
      description: string;
      activityId: string;
      category: MaterialCategory;
      uom: MaterialUom;
      requiredQuantity: number;
      needDate: IsoDate | null;
      supplier: string | null;
      poNumber: string | null;
      poDate: IsoDate | null;
      eta: IsoDate | null;
      remarks: string | null;
    }
  | { type: "MATERIAL_MOVEMENTS"; materialCode: string; kind: MaterialTransactionKind; date: IsoDate; quantity: number; reference: string | null; remarks: string | null }
  | {
      type: "RISKS";
      existingId: string | null;
      code: string;
      title: string;
      category: string | null;
      cause: string | null;
      effect: string | null;
      probability: number;
      impact: number;
      status: RiskStatus;
      response: "AVOID" | "MITIGATE" | "TRANSFER" | "ACCEPT" | null;
      mitigationPlan: string | null;
      owner: string | null;
      activityId: string | null;
      disciplineId: string | null;
      areaId: string | null;
      identifiedDate: IsoDate;
      targetDate: IsoDate | null;
      closedDate: IsoDate | null;
      scheduleImpactDays: number | null;
      costImpact: number | null;
      /** Review to add (assessment changed or new risk). */
      review: { date: IsoDate } | null;
    };

export interface RegisterPlannedRow {
  sheet: string;
  row: number;
  recordType: RegisterSheetType;
  recordKey: string | null;
  action: RegisterAction;
  raw: ParsedRow["raw"];
}

export interface RegisterSheetSummary {
  type: RegisterSheetType;
  sheet: string;
  rows: number;
  inserts: number;
  updates: number;
  errorRows: number;
}

export interface RegisterPlanResult {
  issues: ImportIssue[];
  ops: RegisterOp[];
  rows: RegisterPlannedRow[];
  sheets: RegisterSheetSummary[];
  summary: { totalRows: number; errorCount: number; warningCount: number; inserts: number; updates: number };
  canCommit: boolean;
}

// ---------------------------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------------------------
const norm = (s: string) => s.trim().toUpperCase().replace(/[\s/&-]+/g, "_").replace(/_+/g, "_");

/** Matches an option by code (case-insensitive) or by label (WARNING: label converted). */
function matchOption<T extends string>(value: string, options: ReadonlyArray<{ key: T; label: string }>): { key: T; converted: boolean } | null {
  const n = norm(value);
  const byKey = options.find((o) => o.key === n);
  if (byKey) return { key: byKey.key, converted: false };
  const byLabel = options.find((o) => norm(o.label) === n);
  return byLabel ? { key: byLabel.key, converted: true } : null;
}

export const MATERIAL_CATEGORY_OPTIONS: ReadonlyArray<{ key: MaterialCategory; label: string }> = [
  { key: "PIPE", label: "Pipe" },
  { key: "FITTING", label: "Fittings" },
  { key: "VALVE", label: "Valves" },
  { key: "FLANGE_BOLTING", label: "Flanges & Bolting" },
  { key: "STEEL", label: "Structural Steel" },
  { key: "CABLE", label: "Cable" },
  { key: "INSTRUMENT", label: "Instruments" },
  { key: "EQUIPMENT", label: "Equipment" },
  { key: "CIVIL", label: "Civil Materials" },
  { key: "BULK", label: "Bulk Materials" },
  { key: "OTHER", label: "Other" },
];
export const MATERIAL_UOM_OPTIONS: ReadonlyArray<{ key: MaterialUom; label: string }> = [
  { key: "NOS", label: "Nos" },
  { key: "SET", label: "Set" },
  { key: "METER", label: "m" },
  { key: "KG", label: "kg" },
  { key: "TON", label: "t" },
  { key: "M2", label: "m²" },
  { key: "M3", label: "m³" },
  { key: "LOT", label: "Lot" },
  { key: "DI", label: "Dia-inch" },
];
const MOVEMENT_OPTIONS: ReadonlyArray<{ key: MaterialTransactionKind; label: string }> = [
  { key: "RECEIPT", label: "Receipt at site" },
  { key: "ISSUE", label: "Issue to construction" },
  { key: "RETURN", label: "Return to store" },
];
const RISK_STATUS_OPTIONS: ReadonlyArray<{ key: RiskStatus; label: string }> = [
  { key: "OPEN", label: "Open" },
  { key: "MITIGATING", label: "Mitigating" },
  { key: "OCCURRED", label: "Occurred (issue)" },
  { key: "CLOSED", label: "Closed" },
];
const RESPONSE_OPTIONS: ReadonlyArray<{ key: "AVOID" | "MITIGATE" | "TRANSFER" | "ACCEPT"; label: string }> = [
  { key: "AVOID", label: "Avoid" },
  { key: "MITIGATE", label: "Mitigate" },
  { key: "TRANSFER", label: "Transfer" },
  { key: "ACCEPT", label: "Accept" },
];

const str = (v: ParsedValue | undefined): string | null => (v === null || v === undefined || v === "" ? null : String(v).trim() || null);
const numOrNull = (v: ParsedValue | undefined): number | null => (typeof v === "number" ? v : null);

// ---------------------------------------------------------------------------------------------
// Plan builder
// ---------------------------------------------------------------------------------------------
export interface RegisterPlanInput {
  state: RegisterState;
  sheets: ReadonlyArray<ParsedSheet<RegisterSheetType>>;
  /** Issues found while parsing / mapping (cell formats). */
  parseIssues?: readonly ImportIssue[];
}

export function buildRegisterPlan(input: RegisterPlanInput): RegisterPlanResult {
  const { state } = input;
  const dd = state.dataDate;
  const issues: ImportIssue[] = [...(input.parseIssues ?? []), ...input.sheets.flatMap((s) => s.issues)];
  const ops: RegisterOp[] = [];
  const rows: RegisterPlannedRow[] = [];
  const sheets: RegisterSheetSummary[] = [];

  const ordered = [...input.sheets].sort((a, b) => REGISTER_SHEET_ORDER.indexOf(a.def.type) - REGISTER_SHEET_ORDER.indexOf(b.def.type));
  // Material codes created by the items sheet of this file (for the movements sheet).
  const fileMaterials = new Map<string, { required: number }>();
  // Quantities of the file per item and day (cumulative 150 % check).
  const fileQuantities = new Map<string, Map<IsoDate, number>>();

  for (const ps of ordered) {
    const def = REGISTER_SHEET_DEFS[ps.def.type];
    const summary: RegisterSheetSummary = { type: def.type, sheet: ps.sheet, rows: ps.rows.length, inserts: 0, updates: 0, errorRows: 0 };
    sheets.push(summary);
    const seenKeys = new Map<string, number>();

    for (const row of ps.rows) {
      const v = row.values;
      const rowIssues: ImportIssue[] = [];
      const fieldOf = (key: string) => def.fields.find((f) => f.key === key);
      const add = (severity: ImportIssue["severity"], code: string, key: string | null, message: string) => {
        const f = key ? fieldOf(key) : undefined;
        rowIssues.push({
          severity,
          code,
          sheet: ps.sheet,
          row: row.rowNumber,
          column: key ? (ps.columns[key] ?? null) : null,
          field: f?.label ?? null,
          value: key && v[key] !== undefined && v[key] !== null ? String(v[key]) : null,
          recordKey: null,
          message,
        });
      };
      const requireValue = (key: string) => {
        if (v[key] === null || v[key] === undefined || v[key] === "") {
          if (!row.hasError || !issues.some((i) => i.sheet === ps.sheet && i.row === row.rowNumber && i.field === fieldOf(key)?.label)) add("ERROR", "REQUIRED_FIELD_BLANK", key, `${fieldOf(key)?.label ?? key} is required.`);
          return false;
        }
        return true;
      };
      const notAfterDataDate = (key: string, label?: string) => {
        const d = str(v[key]);
        if (d && dd && compareDates(d, dd) > 0) add("ERROR", "DATE_AFTER_DATA_DATE", key, `${label ?? fieldOf(key)?.label} ${d} is after the project data date ${dd}.`);
      };
      const nonNegative = (key: string) => {
        const n = numOrNull(v[key]);
        if (n !== null && n < 0) add("ERROR", "NEGATIVE_VALUE", key, `${fieldOf(key)?.label} cannot be negative.`);
      };
      const lookup = <T extends { id: string; code: string; name?: string }>(key: string, list: readonly T[], what: string): string | null => {
        const s = str(v[key]);
        if (!s) return null;
        const u = s.toUpperCase();
        const hit = list.find((x) => x.code.toUpperCase() === u) ?? list.find((x) => x.name?.toUpperCase() === u);
        if (!hit) {
          add("ERROR", "UNKNOWN_CODE", key, `${what} "${s}" does not exist in the project.`);
          return null;
        }
        if (hit.code.toUpperCase() !== u) add("WARNING", "VALUE_CONVERTED", key, `${what} name "${s}" matched to code ${hit.code}.`);
        return hit.id;
      };
      const option = <T extends string>(key: string, options: ReadonlyArray<{ key: T; label: string }>, what: string, required = true): T | null => {
        const s = str(v[key]);
        if (!s) {
          if (required) requireValue(key);
          return null;
        }
        const m = matchOption(s, options);
        if (!m) {
          add("ERROR", "INVALID_VALUE", key, `${what} "${s}" is not valid. Use one of: ${options.map((o) => o.key).join(", ")}.`);
          return null;
        }
        if (m.converted) add("WARNING", "VALUE_CONVERTED", key, `${what} "${s}" converted to ${m.key}.`);
        return m.key;
      };

      let op: RegisterOp | null = null;
      let action: RegisterAction = "INSERT";
      let key: string | null = null;

      switch (def.type) {
        case "QUANTITY_PROGRESS": {
          const code = str(v.quantityCode);
          const date = str(v.reportDate);
          requireValue("quantityCode");
          requireValue("reportDate");
          requireValue("quantity");
          nonNegative("quantity");
          nonNegative("manhours");
          notAfterDataDate("reportDate");
          const item = code ? state.quantities.get(code) : undefined;
          if (code && !item) add("ERROR", "UNKNOWN_CODE", "quantityCode", `Quantity item "${code}" does not exist in the project (create it on the Construction page first).`);
          key = code && date ? `${code}|${date}` : null;
          if (item && date) {
            const old = item.byDate.get(date);
            if (old !== undefined) {
              action = "UPDATE";
              add("WARNING", "RECORD_REPLACED", "quantity", `Replaces the quantity recorded for ${code} on ${date} (${old} → ${v.quantity ?? "—"}).`);
            }
            if (typeof v.quantity === "number") {
              const days = fileQuantities.get(item.id) ?? new Map<IsoDate, number>();
              let total = v.quantity;
              for (const [d, q] of item.byDate) if (d !== date && !days.has(d)) total += q;
              for (const [d, q] of days) if (d !== date) total += q;
              if (total > item.planned * 1.5 + 1e-9) {
                add("ERROR", "QUANTITY_OVER_150", "quantity", `Cumulative quantity ${Math.round(total * 1000) / 1000} of ${code} would exceed 150 % of the planned quantity ${item.planned}. Revise the planned quantity first.`);
              } else {
                days.set(date, v.quantity);
                fileQuantities.set(item.id, days);
              }
            }
            if (typeof v.quantity === "number") op = { type: "QUANTITY_PROGRESS", quantityId: item.id, reportDate: date, quantity: v.quantity, manhours: numOrNull(v.manhours), remarks: str(v.remarks) };
          }
          break;
        }
        case "MANPOWER": {
          const date = str(v.reportDate);
          requireValue("reportDate");
          requireValue("planned");
          for (const k of ["planned", "actual", "required", "overtimeHours"]) nonNegative(k);
          if (v.actual !== null && v.actual !== undefined) notAfterDataDate("reportDate", "Actual manpower date");
          const disciplineId = str(v.discipline) ? lookup("discipline", state.disciplines, "Discipline") : (requireValue("discipline"), null);
          const areaId = lookup("area", state.areas, "Area");
          const contractorId = lookup("contractor", state.contractors, "Contractor");
          key = date ? [date, str(v.discipline), str(v.area), str(v.contractor)].map((x) => x ?? "").join("|").toUpperCase() : null;
          if (date && disciplineId && typeof v.planned === "number") {
            action = state.manpowerKeys.has(`${date}|${disciplineId}|${areaId ?? ""}|${contractorId ?? ""}`) ? "UPDATE" : "INSERT";
            op = { type: "MANPOWER", reportDate: date, disciplineId, areaId, contractorId, planned: v.planned, actual: numOrNull(v.actual), required: numOrNull(v.required), overtimeHours: numOrNull(v.overtimeHours), remarks: str(v.remarks) };
          }
          break;
        }
        case "SITE_RECORDS": {
          const date = str(v.reportDate);
          requireValue("reportDate");
          requireValue("manhoursWorked");
          notAfterDataDate("reportDate");
          const counts = ["lti", "recordable", "firstAid", "nearMiss", "observations", "toolboxTalks", "permits"] as const;
          for (const k of ["manhoursWorked", ...counts]) nonNegative(k);
          key = date;
          const existing = date ? state.siteRecords.get(date) : undefined;
          if (existing === "CONFIRMED") add("ERROR", "SITE_DAY_CONFIRMED", "reportDate", `The daily site record of ${date} is CONFIRMED and cannot be changed (a Planning Manager can reopen it).`);
          if (existing === "DRAFT") action = "UPDATE";
          const blank = counts.filter((k) => v[k] === null || v[k] === undefined);
          if (blank.length) add("WARNING", "DEFAULT_APPLIED", null, `Blank ${blank.map((k) => fieldOf(k)?.label).join(", ")} recorded as 0.`);
          if (date && typeof v.manhoursWorked === "number") {
            const n = (k: (typeof counts)[number]) => numOrNull(v[k]) ?? 0;
            op = {
              type: "SITE_RECORDS",
              reportDate: date,
              weather: str(v.weather),
              manhoursWorked: v.manhoursWorked,
              lti: n("lti"),
              recordable: n("recordable"),
              firstAid: n("firstAid"),
              nearMiss: n("nearMiss"),
              observations: n("observations"),
              toolboxTalks: n("toolboxTalks"),
              permits: n("permits"),
              hseRemarks: str(v.hseRemarks),
              siteRemarks: str(v.siteRemarks),
            };
          }
          break;
        }
        case "EQUIPMENT": {
          const date = str(v.reportDate);
          const type = str(v.equipmentType);
          for (const k of ["reportDate", "equipmentType", "planned", "onSite", "working"]) requireValue(k);
          for (const k of ["planned", "onSite", "working", "breakdown", "hours"]) nonNegative(k);
          notAfterDataDate("reportDate");
          const contractorId = lookup("contractor", state.contractors, "Contractor");
          if (date && state.siteRecords.get(date) === "CONFIRMED") add("ERROR", "SITE_DAY_CONFIRMED", "reportDate", `The daily site record of ${date} is CONFIRMED: its equipment cannot be changed.`);
          const breakdown = numOrNull(v.breakdown);
          if (breakdown === null && v.working !== null && v.working !== undefined) add("WARNING", "DEFAULT_APPLIED", "breakdown", "Blank Units Breakdown recorded as 0.");
          const onSite = numOrNull(v.onSite);
          const working = numOrNull(v.working);
          if (onSite !== null && working !== null && working + (breakdown ?? 0) > onSite) add("ERROR", "INVALID_VALUE", "working", "Working + breakdown units cannot exceed the units on site.");
          key = date && type ? `${date}|${type.toLowerCase()}|${str(v.contractor)?.toUpperCase() ?? ""}` : null;
          if (date && type) {
            action = state.equipmentKeys.has(`${date}|${type.toLowerCase()}|${contractorId ?? ""}`) ? "UPDATE" : "INSERT";
            if (onSite !== null && working !== null && typeof v.planned === "number") {
              op = { type: "EQUIPMENT", reportDate: date, equipmentType: type, description: str(v.description), contractorId, planned: v.planned, onSite, working, breakdown: breakdown ?? 0, hours: numOrNull(v.hours), remarks: str(v.remarks) };
            }
          }
          break;
        }
        case "MATERIAL_ITEMS": {
          const code = str(v.code);
          for (const k of ["code", "description", "activityId", "requiredQuantity"]) requireValue(k);
          const category = option("category", MATERIAL_CATEGORY_OPTIONS, "Category");
          const uom = option("uom", MATERIAL_UOM_OPTIONS, "UOM");
          const required = numOrNull(v.requiredQuantity);
          if (required !== null && required <= 0) add("ERROR", "INVALID_VALUE", "requiredQuantity", "Required quantity must be greater than zero.");
          if (code && code.length > 60) add("ERROR", "INVALID_VALUE", "code", "Material code is limited to 60 characters.");
          const actCode = str(v.activityId);
          const activity = actCode ? state.activities.get(actCode) : undefined;
          if (actCode && !activity) add("ERROR", "UNKNOWN_CODE", "activityId", `Activity "${actCode}" does not exist in the project.`);
          if (!str(v.needDate)) add("WARNING", "DEFAULT_APPLIED", "needDate", "Need date is blank: the start of the activity is used as need date.");
          key = code;
          const existing = code ? state.materials.get(code) : undefined;
          if (existing) {
            action = "UPDATE";
            const received = materialBalance(existing.movements, null).received;
            if (required !== null && received > required * MAX_RECEIPT_FACTOR + 1e-9) {
              add("ERROR", "INVALID_VALUE", "requiredQuantity", `Required quantity cannot be lower than ${Math.ceil((received / MAX_RECEIPT_FACTOR) * 1000) / 1000} (received ${received}, max ${MAX_RECEIPT_FACTOR * 100} %).`);
            }
          }
          if (code && required !== null && required > 0) fileMaterials.set(code, { required });
          if (code && activity && category && uom && required !== null && required > 0 && str(v.description)) {
            op = {
              type: "MATERIAL_ITEMS",
              existingId: existing?.id ?? null,
              code,
              description: str(v.description)!,
              activityId: activity.id,
              category,
              uom,
              requiredQuantity: required,
              needDate: str(v.needDate),
              supplier: str(v.supplier),
              poNumber: str(v.poNumber),
              poDate: str(v.poDate),
              eta: str(v.eta),
              remarks: str(v.remarks),
            };
          }
          break;
        }
        case "MATERIAL_MOVEMENTS": {
          // Validated per item below (running balance in date order); here: values and codes.
          const code = str(v.materialCode);
          for (const k of ["materialCode", "date", "quantity"]) requireValue(k);
          const kind = option("kind", MOVEMENT_OPTIONS, "Movement");
          const qty = numOrNull(v.quantity);
          if (qty !== null && qty <= 0) add("ERROR", "INVALID_VALUE", "quantity", "Quantity must be greater than zero (a correction is a reversal, entered in the application).");
          notAfterDataDate("date");
          if (code && !state.materials.has(code) && !fileMaterials.has(code)) add("ERROR", "UNKNOWN_CODE", "materialCode", `Material item "${code}" does not exist in the project or in the Material Items sheet.`);
          key = code && kind && str(v.date) ? `${code}|${kind}|${str(v.date)}|${qty ?? ""}|${str(v.reference) ?? ""}` : null;
          if (code && kind && str(v.date) && qty !== null && qty > 0) op = { type: "MATERIAL_MOVEMENTS", materialCode: code, kind, date: str(v.date)!, quantity: qty, reference: str(v.reference), remarks: str(v.remarks) };
          break;
        }
        case "RISKS": {
          const code = str(v.code);
          for (const k of ["code", "title", "probability", "impact", "identifiedDate"]) requireValue(k);
          const status = option("status", RISK_STATUS_OPTIONS, "Status");
          const response = option("response", RESPONSE_OPTIONS, "Response", false);
          for (const k of ["probability", "impact"]) {
            const n = numOrNull(v[k]);
            if (n !== null && (!Number.isInteger(n) || n < 1 || n > 5)) add("ERROR", "INVALID_VALUE", k, `${fieldOf(k)?.label} must be a whole number from 1 to 5.`);
          }
          nonNegative("scheduleImpactDays");
          nonNegative("costImpact");
          notAfterDataDate("identifiedDate");
          notAfterDataDate("closedDate");
          notAfterDataDate("reviewDate");
          const closed = str(v.closedDate);
          if (status === "CLOSED" && !closed) add("ERROR", "REQUIRED_FIELD_BLANK", "closedDate", "A closed risk needs its closed date.");
          if (status && status !== "CLOSED" && closed) add("ERROR", "INVALID_VALUE", "closedDate", "Only a closed risk has a closed date.");
          const identified = str(v.identifiedDate);
          if (identified && closed && compareDates(closed, identified) < 0) add("ERROR", "INVALID_DATE_ORDER", "closedDate", "Closed date is before the identified date.");
          const actCode = str(v.activityId);
          const activity = actCode ? state.activities.get(actCode) : undefined;
          if (actCode && !activity) add("ERROR", "UNKNOWN_CODE", "activityId", `Activity "${actCode}" does not exist in the project.`);
          const disciplineId = lookup("discipline", state.disciplines, "Discipline");
          const areaId = lookup("area", state.areas, "Area");
          key = code;
          const existing = code ? state.risks.get(code) : undefined;
          if (existing) action = "UPDATE";
          const p = numOrNull(v.probability);
          const i = numOrNull(v.impact);
          const days = numOrNull(v.scheduleImpactDays);
          const cost = numOrNull(v.costImpact);
          const changed = !existing || existing.probability !== p || existing.impact !== i || existing.status !== status || existing.scheduleImpactDays !== days || existing.costImpact !== cost;
          let review: { date: IsoDate } | null = null;
          if (changed && status && identified) {
            const given = str(v.reviewDate);
            const date = given ?? (status === "CLOSED" ? closed : null) ?? dd;
            if (!date) add("ERROR", "REQUIRED_FIELD_BLANK", "reviewDate", "Enter the review date (the project has no data date).");
            else {
              if (!given) add("WARNING", "DEFAULT_APPLIED", "reviewDate", `${existing ? "Assessment changed" : "New risk"}: review dated ${date} (${status === "CLOSED" && closed ? "closed date" : "data date"}).`);
              // (An identified date after the data date is already an error.)
              if (compareDates(date, identified) < 0 && !(dd && compareDates(identified, dd) > 0)) add("ERROR", "INVALID_DATE_ORDER", "reviewDate", `The review date ${date} is before the identified date ${identified}.`);
              if (existing?.lastReviewDate && compareDates(date, existing.lastReviewDate) < 0) add("ERROR", "INVALID_DATE_ORDER", "reviewDate", `The review date ${date} is before the previous review (${existing.lastReviewDate}).`);
              review = { date };
            }
          }
          if (code && str(v.title) && p !== null && i !== null && status && identified) {
            op = {
              type: "RISKS",
              existingId: existing?.id ?? null,
              code,
              title: str(v.title)!,
              category: str(v.category),
              cause: str(v.cause),
              effect: str(v.effect),
              probability: p,
              impact: i,
              status,
              response,
              mitigationPlan: str(v.mitigationPlan),
              owner: str(v.owner),
              activityId: activity?.id ?? null,
              disciplineId,
              areaId,
              identifiedDate: identified,
              targetDate: str(v.targetDate),
              closedDate: closed,
              scheduleImpactDays: days,
              costImpact: cost,
              review,
            };
          }
          break;
        }
      }

      if (key && def.type !== "MATERIAL_MOVEMENTS") {
        const first = seenKeys.get(key);
        if (first !== undefined) add("ERROR", "DUPLICATE_KEY", null, `Same record as row ${first} of this sheet.`);
        else seenKeys.set(key, row.rowNumber);
      }
      const recordKey = key ? key.split("|").slice(0, 2).join(" · ") : null;
      for (const issue of rowIssues) issue.recordKey = recordKey;
      issues.push(...rowIssues);
      const hasError = row.hasError || rowIssues.some((x) => x.severity === "ERROR");
      if (hasError) summary.errorRows++;
      else if (op) {
        ops.push(op);
        if (action === "UPDATE") summary.updates++;
        else summary.inserts++;
      }
      rows.push({ sheet: ps.sheet, row: row.rowNumber, recordType: def.type, recordKey, action: hasError || !op ? "SKIPPED" : action, raw: row.raw });
    }
  }

  const rejected = validateMovements(state, ops, rows, issues, fileMaterials);
  const movementSheet = sheets.find((x) => x.type === "MATERIAL_MOVEMENTS");
  if (movementSheet && rejected) {
    movementSheet.inserts -= rejected;
    movementSheet.errorRows += rejected;
  }

  const errors = issues.filter((x) => x.severity === "ERROR").length;
  return {
    issues,
    ops,
    rows,
    sheets,
    summary: {
      totalRows: rows.length,
      errorCount: errors,
      warningCount: issues.length - errors,
      inserts: sheets.reduce((a, s) => a + s.inserts, 0),
      updates: sheets.reduce((a, s) => a + s.updates, 0),
    },
    canCommit: errors === 0 && ops.length > 0,
  };
}

/**
 * Movements per item, applied in date order (file order on the same date) on top of the recorded
 * ones: each must keep the balance consistent and receipts within 150 % of the required quantity
 * (the required quantity of the file when the items sheet changes it). Already recorded = ERROR.
 */
function validateMovements(state: RegisterState, ops: RegisterOp[], rows: RegisterPlannedRow[], issues: ImportIssue[], fileMaterials: ReadonlyMap<string, { required: number }>): number {
  const movementRows = rows.filter((r) => r.recordType === "MATERIAL_MOVEMENTS" && r.action !== "SKIPPED");
  const movementOps = ops.filter((o): o is Extract<RegisterOp, { type: "MATERIAL_MOVEMENTS" }> => o.type === "MATERIAL_MOVEMENTS");
  if (movementOps.length === 0) return 0;
  const byItem = new Map<string, Array<{ op: (typeof movementOps)[number]; row: RegisterPlannedRow; index: number }>>();
  movementOps.forEach((op, index) => {
    const row = movementRows[index]!;
    byItem.set(op.materialCode, [...(byItem.get(op.materialCode) ?? []), { op, row, index }]);
  });
  const rejected = new Set<(typeof movementOps)[number]>();
  for (const [code, list] of byItem) {
    const existing = state.materials.get(code);
    const required = fileMaterials.get(code)?.required ?? existing?.required ?? 0;
    const movements: MaterialMovement[] = existing ? existing.movements.map((m) => ({ ...m })) : [];
    const reversed = new Set(existing?.movements.filter((m) => m.reversesId).map((m) => m.reversesId!) ?? []);
    const seenInFile = new Set<string>();
    const sorted = [...list].sort((a, b) => compareDates(a.op.date, b.op.date) || a.index - b.index);
    for (const { op, row } of sorted) {
      const sig = `${op.kind}|${op.date}|${op.quantity}|${op.reference ?? ""}`;
      const fail = (code2: string, message: string) => {
        issues.push({ severity: "ERROR", code: code2, sheet: row.sheet, row: row.row, column: null, field: null, value: null, recordKey: row.recordKey, message });
        rejected.add(op);
        row.action = "SKIPPED";
      };
      const recorded = existing?.movements.find((m) => !m.reversesId && !reversed.has(m.id) && `${m.kind}|${m.date}|${m.quantity}|${m.reference ?? ""}` === sig);
      if (recorded) {
        fail("DUPLICATE_MOVEMENT", `This ${op.kind.toLowerCase()} of ${op.quantity} on ${op.date}${op.reference ? ` (${op.reference})` : ""} is already recorded for ${code}. Movements are never imported twice.`);
        continue;
      }
      if (seenInFile.has(sig)) {
        fail("DUPLICATE_MOVEMENT", `Same movement as another row of this sheet (${code} ${op.kind} ${op.quantity} on ${op.date}).`);
        continue;
      }
      seenInFile.add(sig);
      const next: MaterialMovement = { id: `file-${row.sheet}-${row.row}`, kind: op.kind, date: op.date, quantity: op.quantity, reversesId: null };
      const error = movementError({ requiredQuantity: required, movements }, next, state.dataDate);
      if (error) {
        fail("MATERIAL_BALANCE", `${code}: ${error}`);
        continue;
      }
      movements.push(next);
    }
  }
  if (rejected.size) {
    for (let i = ops.length - 1; i >= 0; i--) if (rejected.has(ops[i] as (typeof movementOps)[number])) ops.splice(i, 1);
  }
  return rejected.size;
}
