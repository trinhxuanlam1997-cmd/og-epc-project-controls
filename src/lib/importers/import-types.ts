/** Shared types of the Excel import pipeline. */
import type { IsoDate } from "@/lib/types/project";

export type ImportMode = "INITIAL_IMPORT" | "UPDATE_SCHEDULE" | "PROGRESS_UPDATE" | "FULL_REFRESH";
export type ImportSheetType = "WBS" | "ACTIVITIES" | "RELATIONSHIPS" | "PROGRESS" | "MILESTONES";
export type IssueSeverity = "ERROR" | "WARNING";

export const IMPORT_MODES: ReadonlyArray<{ mode: ImportMode; label: string; description: string }> = [
  {
    mode: "INITIAL_IMPORT",
    label: "Initial Import",
    description: "First load of a project that has no activities yet: WBS, activities, relationships, milestones and progress.",
  },
  {
    mode: "UPDATE_SCHEDULE",
    label: "Update Existing Schedule",
    description: "Adds new and updates changed records. Nothing is deleted.",
  },
  {
    mode: "PROGRESS_UPDATE",
    label: "Progress Update",
    description: "Updates progress only (status, % complete, actual dates, remaining duration) and appends progress history.",
  },
  {
    mode: "FULL_REFRESH",
    label: "Full Schedule Refresh",
    description: "Refreshes the current schedule from the file. Records not in the file are listed; they are deleted only if you select them.",
  },
];

/** One validation finding, located by sheet / Excel row / column. */
export interface ImportIssue {
  severity: IssueSeverity;
  /** Stable rule code, e.g. DUPLICATE_ACTIVITY_ID. */
  code: string;
  sheet: string;
  /** Excel row number (null for file- or sheet-level issues). */
  row: number | null;
  /** Column letter (e.g. "C"), when the issue concerns one cell. */
  column: string | null;
  /** Field label, e.g. "Activity ID". */
  field: string | null;
  /** Cell value as read. */
  value: string | null;
  /** Business key of the record, e.g. activity ID. */
  recordKey: string | null;
  message: string;
}

export type FieldKind =
  | "text"
  | "date"
  | "number"
  | "integer"
  | "percent"
  | "boolean"
  | "activityStatus"
  | "activityType"
  | "relationshipType";

export type ParsedValue = string | number | boolean | IsoDate | null;

/** A parsed row: values keyed by field key; only mapped fields are present. */
export interface ParsedRow {
  sheet: string;
  rowNumber: number;
  values: Record<string, ParsedValue>;
  /** Mapped fields (a mapped blank cell is present with value null). */
  mapped: ReadonlySet<string>;
  /** Raw cell text by header label (kept unchanged for import_rows.raw). */
  raw: Record<string, string | number | boolean | null>;
  /** True when at least one ERROR was found while parsing this row. */
  hasError: boolean;
}
