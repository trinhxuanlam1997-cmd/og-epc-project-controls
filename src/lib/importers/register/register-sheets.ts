/**
 * Sheets of the "Site & register data" Excel import (template public/templates/OG_EPC_Site_Register_Template.xlsx):
 * daily quantities, manpower, daily site records, equipment, material items / movements and risks.
 * Codes (activity, discipline, area, contractor, material, risk) refer to records of the project.
 */
import { headerScore } from "../column-mapping";
import type { HeaderCell, SheetData } from "../excel-reader";
import type { FieldDef, SheetDef } from "../field-definitions";

export type RegisterSheetType = "QUANTITY_PROGRESS" | "MANPOWER" | "SITE_RECORDS" | "EQUIPMENT" | "MATERIAL_ITEMS" | "MATERIAL_MOVEMENTS" | "RISKS";

/** Permission needed to import a sheet (same as manual entry). */
export type RegisterAccess = "updateProgress" | "manageControls";

export interface RegisterSheetDef extends SheetDef<RegisterSheetType> {
  access: RegisterAccess;
}

const REMARKS: FieldDef = { key: "remarks", label: "Remarks", kind: "text", aliases: ["remark", "notes", "comments"] };
const REPORT_DATE: FieldDef = { key: "reportDate", label: "Report Date", kind: "date", aliases: ["date", "day"], required: true };
const DISCIPLINE: FieldDef = { key: "discipline", label: "Discipline", kind: "text", aliases: ["discipline code", "discipline name"] };
const AREA: FieldDef = { key: "area", label: "Area", kind: "text", aliases: ["area code", "unit"] };
const CONTRACTOR: FieldDef = { key: "contractor", label: "Contractor", kind: "text", aliases: ["subcontractor", "contractor code"] };

export const REGISTER_SHEET_DEFS: Record<RegisterSheetType, RegisterSheetDef> = {
  QUANTITY_PROGRESS: {
    type: "QUANTITY_PROGRESS",
    templateName: "R1_Quantities",
    label: "Daily Quantities",
    access: "updateProgress",
    namePatterns: [/^r?1[\s_-]*quantit/i, /quantit/i],
    keyFields: ["quantityCode", "reportDate"],
    fields: [
      { key: "quantityCode", label: "Quantity Code", kind: "text", aliases: ["quantity item", "item code", "code"], required: true },
      REPORT_DATE,
      { key: "quantity", label: "Quantity Installed", kind: "number", aliases: ["quantity", "installed", "qty"], required: true },
      { key: "manhours", label: "Actual Manhours", kind: "number", aliases: ["manhours", "mh", "actual mh"] },
      REMARKS,
    ],
  },
  MANPOWER: {
    type: "MANPOWER",
    templateName: "R2_Manpower",
    label: "Manpower",
    access: "updateProgress",
    namePatterns: [/^r?2[\s_-]*manpower/i, /manpower|headcount/i],
    keyFields: ["reportDate", "discipline", "area", "contractor"],
    fields: [
      REPORT_DATE,
      { ...DISCIPLINE, required: true },
      AREA,
      CONTRACTOR,
      { key: "planned", label: "Planned Manpower", kind: "integer", aliases: ["planned", "planned headcount"], required: true },
      { key: "actual", label: "Actual Manpower", kind: "integer", aliases: ["actual", "actual headcount"] },
      { key: "required", label: "Required Manpower", kind: "integer", aliases: ["required", "required headcount"] },
      { key: "overtimeHours", label: "Overtime Hours", kind: "number", aliases: ["overtime", "ot hours"] },
      REMARKS,
    ],
  },
  SITE_RECORDS: {
    type: "SITE_RECORDS",
    templateName: "R3_Site_Records",
    label: "Daily Site Records",
    access: "manageControls",
    namePatterns: [/^r?3[\s_-]*site/i, /site[\s_-]*record|daily[\s_-]*site|hse/i],
    keyFields: ["reportDate"],
    fields: [
      REPORT_DATE,
      { key: "weather", label: "Weather", kind: "text" },
      { key: "manhoursWorked", label: "Manhours Worked", kind: "number", aliases: ["manhours", "site manhours"], required: true },
      { key: "lti", label: "LTI", kind: "integer", aliases: ["lost time injuries", "lti count"] },
      { key: "recordable", label: "Recordable Incidents", kind: "integer", aliases: ["recordable", "recordables"] },
      { key: "firstAid", label: "First Aid Cases", kind: "integer", aliases: ["first aid"] },
      { key: "nearMiss", label: "Near Misses", kind: "integer", aliases: ["near miss"] },
      { key: "observations", label: "HSE Observations", kind: "integer", aliases: ["observations"] },
      { key: "toolboxTalks", label: "Toolbox Talks", kind: "integer", aliases: ["tbt"] },
      { key: "permits", label: "Permits Issued", kind: "integer", aliases: ["permits", "ptw"] },
      { key: "hseRemarks", label: "HSE Remarks", kind: "text" },
      { key: "siteRemarks", label: "Site Remarks", kind: "text", aliases: ["remarks"] },
    ],
  },
  EQUIPMENT: {
    type: "EQUIPMENT",
    templateName: "R4_Equipment",
    label: "Equipment",
    access: "manageControls",
    namePatterns: [/^r?4[\s_-]*equip/i, /equipment|plant/i],
    keyFields: ["reportDate", "equipmentType", "contractor"],
    fields: [
      REPORT_DATE,
      { key: "equipmentType", label: "Equipment Type", kind: "text", aliases: ["equipment", "type"], required: true },
      { key: "description", label: "Description", kind: "text" },
      CONTRACTOR,
      { key: "planned", label: "Planned Units", kind: "integer", aliases: ["planned"], required: true },
      { key: "onSite", label: "Units On Site", kind: "integer", aliases: ["on site"], required: true },
      { key: "working", label: "Units Working", kind: "integer", aliases: ["working"], required: true },
      { key: "breakdown", label: "Units Breakdown", kind: "integer", aliases: ["breakdown"] },
      { key: "hours", label: "Working Hours", kind: "number", aliases: ["hours"] },
      REMARKS,
    ],
  },
  MATERIAL_ITEMS: {
    type: "MATERIAL_ITEMS",
    templateName: "R5_Material_Items",
    label: "Material Items (MTO)",
    access: "manageControls",
    namePatterns: [/^r?5[\s_-]*material/i, /mto|material[\s_-]*item/i],
    keyFields: ["code"],
    fields: [
      { key: "code", label: "Material Code", kind: "text", aliases: ["item code", "mto code", "code"], required: true },
      { key: "description", label: "Description", kind: "text", required: true },
      { key: "activityId", label: "Activity ID", kind: "text", aliases: ["activity"], required: true },
      { key: "category", label: "Category", kind: "text", required: true },
      { key: "uom", label: "UOM", kind: "text", aliases: ["unit"], required: true },
      { key: "requiredQuantity", label: "Required Quantity", kind: "number", aliases: ["required qty", "mto quantity", "quantity"], required: true },
      { key: "needDate", label: "Need Date", kind: "date", aliases: ["required on site", "ros date"] },
      { key: "supplier", label: "Supplier", kind: "text", aliases: ["vendor"] },
      { key: "poNumber", label: "PO Number", kind: "text", aliases: ["po", "po no"] },
      { key: "poDate", label: "PO Date", kind: "date" },
      { key: "eta", label: "ETA", kind: "date", aliases: ["expected delivery", "eta site"] },
      REMARKS,
    ],
  },
  MATERIAL_MOVEMENTS: {
    type: "MATERIAL_MOVEMENTS",
    templateName: "R6_Material_Movements",
    label: "Material Receipts / Issues",
    access: "manageControls",
    namePatterns: [/^r?6[\s_-]*material/i, /receipt|movement|mrr|miv/i],
    keyFields: ["materialCode", "kind", "date"],
    fields: [
      { key: "materialCode", label: "Material Code", kind: "text", aliases: ["item code", "mto code"], required: true },
      { key: "kind", label: "Movement", kind: "text", aliases: ["movement type", "type", "transaction"], required: true },
      { key: "date", label: "Date", kind: "date", aliases: ["transaction date", "receipt date"], required: true },
      { key: "quantity", label: "Quantity", kind: "number", aliases: ["qty"], required: true },
      { key: "reference", label: "Reference", kind: "text", aliases: ["mrr", "miv", "document no", "reference no"] },
      REMARKS,
    ],
  },
  RISKS: {
    type: "RISKS",
    templateName: "R7_Risks",
    label: "Risk Register",
    access: "manageControls",
    namePatterns: [/^r?7[\s_-]*risk/i, /risk/i],
    keyFields: ["code"],
    fields: [
      { key: "code", label: "Risk ID", kind: "text", aliases: ["risk code", "id"], required: true },
      { key: "title", label: "Title", kind: "text", aliases: ["risk title", "risk description"], required: true },
      { key: "category", label: "Category", kind: "text" },
      { key: "cause", label: "Cause", kind: "text" },
      { key: "effect", label: "Effect", kind: "text" },
      { key: "probability", label: "Probability (1-5)", kind: "integer", aliases: ["probability", "likelihood", "p"], required: true },
      { key: "impact", label: "Impact (1-5)", kind: "integer", aliases: ["impact", "consequence", "i"], required: true },
      { key: "status", label: "Status", kind: "text", required: true },
      { key: "response", label: "Response", kind: "text", aliases: ["response strategy", "strategy"] },
      { key: "mitigationPlan", label: "Mitigation Plan", kind: "text", aliases: ["mitigation"] },
      { key: "owner", label: "Owner", kind: "text", aliases: ["risk owner"] },
      { key: "activityId", label: "Activity ID", kind: "text", aliases: ["activity"] },
      DISCIPLINE,
      AREA,
      { key: "identifiedDate", label: "Identified Date", kind: "date", aliases: ["date identified", "raised date"], required: true },
      { key: "targetDate", label: "Target Date", kind: "date" },
      { key: "closedDate", label: "Closed Date", kind: "date" },
      { key: "scheduleImpactDays", label: "Schedule Impact (d)", kind: "number", aliases: ["schedule impact", "delay days"] },
      { key: "costImpact", label: "Cost Impact", kind: "number" },
      { key: "reviewDate", label: "Review Date", kind: "date", aliases: ["assessment date", "last review"] },
    ],
  },
};

/** Order in which sheets are applied (materials before their movements). */
export const REGISTER_SHEET_ORDER: readonly RegisterSheetType[] = ["MATERIAL_ITEMS", "MATERIAL_MOVEMENTS", "RISKS", "QUANTITY_PROGRESS", "MANPOWER", "SITE_RECORDS", "EQUIPMENT"];

/** Detects the register sheet of a worksheet: by name (with matching headers), then by headers. */
export function detectRegisterSheet(sheet: Pick<SheetData, "name" | "headers">): RegisterSheetType | null {
  for (const type of REGISTER_SHEET_ORDER) {
    const def = REGISTER_SHEET_DEFS[type];
    if (def.namePatterns.some((p) => p.test(sheet.name.trim())) && headerScore(def, sheet.headers) >= 2) return type;
  }
  let best: { type: RegisterSheetType; score: number } | null = null;
  for (const type of REGISTER_SHEET_ORDER) {
    const score = headerScore(REGISTER_SHEET_DEFS[type], sheet.headers);
    if (score >= 3 && (!best || score > best.score)) best = { type, score };
  }
  return best?.type ?? null;
}

/** Required fields not mapped / columns that do not exist / columns used twice. */
export function registerMappingProblems(def: RegisterSheetDef, mapping: Record<string, number | null>, headers: readonly HeaderCell[]): Array<{ field: string; message: string }> {
  const problems: Array<{ field: string; message: string }> = [];
  const valid = new Set(headers.map((h) => h.index));
  const usedBy = new Map<number, string>();
  for (const f of def.fields) {
    const col = mapping[f.key] ?? null;
    if (col === null) {
      if (f.required) problems.push({ field: f.label, message: "Required field is not mapped to a column." });
      continue;
    }
    if (!valid.has(col)) problems.push({ field: f.label, message: `Mapped column ${col} does not exist in sheet.` });
    else if (usedBy.has(col)) problems.push({ field: f.label, message: `Column is already mapped to "${usedBy.get(col)}".` });
    else usedBy.set(col, f.label);
  }
  return problems;
}
