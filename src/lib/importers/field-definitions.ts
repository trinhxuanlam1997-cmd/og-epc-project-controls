/**
 * Import sheet and column definitions of the O&G EPC P6-aligned Excel template
 * (samples/p6/OG_EPC_P6_Import_Template_Blank.xlsx). Aliases cover common Primavera P6 export labels
 * so that columns of a P6 layout are mapped automatically; the user can always change the mapping.
 */
import type { FieldKind, ImportMode, ImportSheetType } from "./import-types";

export interface FieldDef {
  key: string;
  /** Column header of the template. */
  label: string;
  kind: FieldKind;
  /** Other header texts that map to this field (compared after normalisation). */
  aliases?: readonly string[];
  /** Must be mapped and non-blank for schedule imports. */
  required?: boolean;
  /** Field carries progress (used by PROGRESS_UPDATE from the activities sheet). */
  progress?: boolean;
}

export interface SheetDef<T extends string = ImportSheetType> {
  type: T;
  /** Sheet name in the template. */
  templateName: string;
  label: string;
  /** Patterns that identify the sheet by name. */
  namePatterns: readonly RegExp[];
  fields: readonly FieldDef[];
  /** Fields forming the business key of a row (default: per schedule sheet type). */
  keyFields?: readonly string[];
}

const PROJECT_ID: FieldDef = { key: "projectId", label: "Project ID", kind: "text", aliases: ["project", "project code"] };
const REMARKS: FieldDef = { key: "remarks", label: "Remarks", kind: "text", aliases: ["remark", "notes", "comments"] };

export const SHEET_DEFS: Record<ImportSheetType, SheetDef> = {
  ACTIVITIES: {
    type: "ACTIVITIES",
    templateName: "01_Activities",
    label: "Activities",
    namePatterns: [/^0?1[\s_-]*activit/i, /^activit/i, /^tasks?$/i, /task/i],
    fields: [
      PROJECT_ID,
      { key: "wbsCode", label: "WBS Code", kind: "text", aliases: ["wbs", "wbs id"], required: true },
      { key: "activityId", label: "Activity ID", kind: "text", aliases: ["task code", "act id", "activity code"], required: true, progress: true },
      { key: "activityName", label: "Activity Name", kind: "text", aliases: ["task name", "activity description", "description"], required: true },
      { key: "status", label: "Activity Status", kind: "activityStatus", aliases: ["status"], progress: true },
      { key: "activityType", label: "Activity Type", kind: "activityType", aliases: ["type", "task type"] },
      { key: "calendar", label: "Calendar", kind: "text", aliases: ["calendar name", "calendar id"] },
      { key: "originalDuration", label: "Original Duration (d)", kind: "number", aliases: ["original duration", "orig dur", "od", "planned duration"] },
      { key: "actualDuration", label: "Actual Duration (d)", kind: "number", aliases: ["actual duration", "act dur"] },
      { key: "remainingDuration", label: "Remaining Duration (d)", kind: "number", aliases: ["remaining duration", "rem dur", "rd"], progress: true },
      { key: "blStart", label: "BL Start", kind: "date", aliases: ["bl project start", "bl1 start", "baseline start"] },
      { key: "blFinish", label: "BL Finish", kind: "date", aliases: ["bl project finish", "bl1 finish", "baseline finish"] },
      { key: "currentStart", label: "Current Start", kind: "date", aliases: ["start"] },
      { key: "currentFinish", label: "Current Finish", kind: "date", aliases: ["finish"] },
      { key: "actualStart", label: "Actual Start", kind: "date", progress: true },
      { key: "actualFinish", label: "Actual Finish", kind: "date", progress: true },
      { key: "earlyStart", label: "Early Start", kind: "date" },
      { key: "earlyFinish", label: "Early Finish", kind: "date" },
      { key: "lateStart", label: "Late Start", kind: "date" },
      { key: "lateFinish", label: "Late Finish", kind: "date" },
      { key: "totalFloat", label: "Total Float (d)", kind: "number", aliases: ["total float", "tf"] },
      { key: "freeFloat", label: "Free Float (d)", kind: "number", aliases: ["free float", "ff"] },
      { key: "physicalPct", label: "Physical % Complete", kind: "percent", aliases: ["physical percent complete", "physical %", "physical complete"], progress: true },
      { key: "durationPct", label: "Duration % Complete", kind: "percent", aliases: ["duration percent complete", "duration %"], progress: true },
      { key: "dataDate", label: "Data Date", kind: "date", aliases: ["status date", "cut off", "cut-off date"], progress: true },
      { key: "criticalFlag", label: "Critical Flag (P6)", kind: "boolean", aliases: ["critical", "critical flag", "critical (p6)"] },
      { key: "responsibleContractor", label: "Responsible Contractor", kind: "text", aliases: ["contractor", "subcontractor", "responsible"] },
      { key: "areaSystem", label: "Area / System", kind: "text", aliases: ["area", "area system", "system"] },
      REMARKS,
    ],
  },
  RELATIONSHIPS: {
    type: "RELATIONSHIPS",
    templateName: "02_Relationships",
    label: "Relationships",
    namePatterns: [/^0?2[\s_-]*relation/i, /relation/i, /logic/i, /predecessor/i],
    fields: [
      PROJECT_ID,
      { key: "predecessorId", label: "Predecessor Activity ID", kind: "text", aliases: ["predecessor", "pred id", "predecessor id"], required: true },
      { key: "successorId", label: "Successor Activity ID", kind: "text", aliases: ["successor", "succ id", "successor id"], required: true },
      { key: "relationshipType", label: "Relationship Type", kind: "relationshipType", aliases: ["type", "relationship", "rel type"], required: true },
      { key: "lag", label: "Lag (d)", kind: "number", aliases: ["lag", "lag days"] },
      { key: "lagCalendar", label: "Lag Calendar", kind: "text" },
      REMARKS,
    ],
  },
  PROGRESS: {
    type: "PROGRESS",
    templateName: "03_Progress",
    label: "Progress",
    namePatterns: [/^0?3[\s_-]*progress/i, /progress/i],
    fields: [
      PROJECT_ID,
      { key: "dataDate", label: "Data Date", kind: "date", aliases: ["status date", "cut off", "cut-off date"], required: true, progress: true },
      { key: "wbsCode", label: "WBS Code", kind: "text", aliases: ["wbs"] },
      { key: "activityId", label: "Activity ID", kind: "text", aliases: ["task code", "act id"], required: true, progress: true },
      { key: "physicalPct", label: "Physical % Complete", kind: "percent", aliases: ["physical percent complete", "physical %"], required: true, progress: true },
      { key: "durationPct", label: "Duration % Complete", kind: "percent", aliases: ["duration percent complete", "duration %"], progress: true },
      { key: "actualStart", label: "Actual Start", kind: "date", progress: true },
      { key: "actualFinish", label: "Actual Finish", kind: "date", progress: true },
      { key: "remainingDuration", label: "Remaining Duration (d)", kind: "number", aliases: ["remaining duration", "rem dur"], progress: true },
      { key: "progressQuantity", label: "Progress Quantity", kind: "number", aliases: ["quantity", "progress qty"] },
      { key: "uom", label: "UOM", kind: "text", aliases: ["unit", "unit of measure"] },
      REMARKS,
    ],
  },
  WBS: {
    type: "WBS",
    templateName: "04_WBS",
    label: "WBS",
    namePatterns: [/^0?4[\s_-]*wbs/i, /^wbs/i],
    fields: [
      PROJECT_ID,
      { key: "wbsCode", label: "WBS Code", kind: "text", aliases: ["wbs", "wbs id"], required: true },
      { key: "wbsName", label: "WBS Name", kind: "text", aliases: ["name", "wbs description"], required: true },
      { key: "parentWbsCode", label: "Parent WBS Code", kind: "text", aliases: ["parent wbs", "parent"] },
      { key: "wbsLevel", label: "WBS Level", kind: "integer", aliases: ["level"] },
      { key: "responsibleOrganization", label: "Responsible Organization", kind: "text", aliases: ["responsible", "organization", "obs"] },
      REMARKS,
    ],
  },
  MILESTONES: {
    type: "MILESTONES",
    templateName: "05_Milestones",
    label: "Milestones",
    namePatterns: [/^0?5[\s_-]*milestone/i, /milestone/i],
    fields: [
      PROJECT_ID,
      { key: "milestoneId", label: "Milestone ID", kind: "text", aliases: ["milestone code", "activity id"], required: true },
      { key: "milestoneName", label: "Milestone Name", kind: "text", aliases: ["milestone", "name", "description"], required: true },
      { key: "wbsCode", label: "WBS Code", kind: "text", aliases: ["wbs"] },
      { key: "baselineDate", label: "Baseline Date", kind: "date", aliases: ["bl date", "baseline", "contract date"], required: true },
      { key: "currentDate", label: "Current Date", kind: "date", aliases: ["scheduled date", "current"] },
      { key: "actualDate", label: "Actual Date", kind: "date", aliases: ["actual"] },
      { key: "forecastDate", label: "Forecast Date", kind: "date", aliases: ["forecast"] },
      { key: "status", label: "Status", kind: "text" },
      { key: "totalFloat", label: "Total Float (d)", kind: "number", aliases: ["total float", "tf"] },
      REMARKS,
    ],
  },
};

export const SHEET_TYPES_IN_ORDER: readonly ImportSheetType[] = ["WBS", "ACTIVITIES", "RELATIONSHIPS", "MILESTONES", "PROGRESS"];

/** Sheets each import mode may use, and those it requires. */
export const MODE_SHEETS: Record<ImportMode, { allowed: readonly ImportSheetType[]; required: readonly ImportSheetType[] }> = {
  INITIAL_IMPORT: { allowed: SHEET_TYPES_IN_ORDER, required: ["ACTIVITIES"] },
  UPDATE_SCHEDULE: { allowed: SHEET_TYPES_IN_ORDER, required: [] },
  PROGRESS_UPDATE: { allowed: ["ACTIVITIES", "PROGRESS"], required: [] },
  FULL_REFRESH: { allowed: SHEET_TYPES_IN_ORDER, required: ["ACTIVITIES"] },
};

/** Fields that must be mapped for a sheet in a mode. */
export function requiredFields(sheet: SheetDef, mode: ImportMode): FieldDef[] {
  if (mode === "PROGRESS_UPDATE" && sheet.type === "ACTIVITIES") {
    return sheet.fields.filter((f) => f.key === "activityId");
  }
  return sheet.fields.filter((f) => f.required);
}

export function fieldDef(type: ImportSheetType, key: string): FieldDef {
  const f = SHEET_DEFS[type].fields.find((x) => x.key === key);
  if (!f) throw new Error(`Unknown field ${type}.${key}`);
  return f;
}
