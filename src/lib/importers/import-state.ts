/**
 * Snapshot of a project's current schedule as the importer needs it (loaded from the database by
 * the import service) and the canonical activity record compared during an import.
 */
import type { ActivityStatus, ActivityType, RelationshipType } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

/** Activity values the importer reads, compares and writes (template field keys). */
export interface ActivityState {
  activityId: string;
  wbsCode: string;
  activityName: string;
  status: ActivityStatus;
  activityType: ActivityType;
  calendar: string | null;
  originalDuration: number;
  actualDuration: number | null;
  remainingDuration: number | null;
  blStart: IsoDate | null;
  blFinish: IsoDate | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  earlyStart: IsoDate | null;
  earlyFinish: IsoDate | null;
  lateStart: IsoDate | null;
  lateFinish: IsoDate | null;
  totalFloat: number | null;
  freeFloat: number | null;
  physicalPct: number;
  durationPct: number;
  criticalFlag: boolean;
  responsibleContractor: string | null;
  areaCode: string | null;
  systemCode: string | null;
}

export type ActivityStateKey = Exclude<keyof ActivityState, "activityId">;

/** Fields compared between file and database, with display labels. */
export const ACTIVITY_COMPARE_FIELDS: ReadonlyArray<{ key: ActivityStateKey; label: string; progress: boolean }> = [
  { key: "wbsCode", label: "WBS Code", progress: false },
  { key: "activityName", label: "Activity Name", progress: false },
  { key: "status", label: "Activity Status", progress: true },
  { key: "activityType", label: "Activity Type", progress: false },
  { key: "calendar", label: "Calendar", progress: false },
  { key: "originalDuration", label: "Original Duration (d)", progress: false },
  { key: "actualDuration", label: "Actual Duration (d)", progress: true },
  { key: "remainingDuration", label: "Remaining Duration (d)", progress: true },
  { key: "blStart", label: "BL Start", progress: false },
  { key: "blFinish", label: "BL Finish", progress: false },
  { key: "currentStart", label: "Current Start", progress: false },
  { key: "currentFinish", label: "Current Finish", progress: false },
  { key: "actualStart", label: "Actual Start", progress: true },
  { key: "actualFinish", label: "Actual Finish", progress: true },
  { key: "earlyStart", label: "Early Start", progress: false },
  { key: "earlyFinish", label: "Early Finish", progress: false },
  { key: "lateStart", label: "Late Start", progress: false },
  { key: "lateFinish", label: "Late Finish", progress: false },
  { key: "totalFloat", label: "Total Float (d)", progress: false },
  { key: "freeFloat", label: "Free Float (d)", progress: false },
  { key: "physicalPct", label: "Physical % Complete", progress: true },
  { key: "durationPct", label: "Duration % Complete", progress: true },
  { key: "criticalFlag", label: "Critical Flag (P6)", progress: false },
  { key: "responsibleContractor", label: "Responsible Contractor", progress: false },
  { key: "areaCode", label: "Area", progress: false },
  { key: "systemCode", label: "System", progress: false },
];

export interface ExistingActivity extends ActivityState {
  id: string;
  /** Activity has progress_updates rows (history is kept, so it cannot be deleted). */
  hasProgressHistory: boolean;
}

export interface ExistingRelationship {
  id: string;
  predecessor: string;
  successor: string;
  type: RelationshipType;
  lag: number;
  lagCalendar: string | null;
}

export interface ExistingWbs {
  id: string;
  code: string;
  name: string;
  parentCode: string | null;
}

export interface ExistingMilestone {
  id: string;
  code: string;
  name: string;
  wbsCode: string | null;
  baselineDate: IsoDate;
  scheduledDate: IsoDate | null;
  forecastDate: IsoDate | null;
  actualDate: IsoDate | null;
  totalFloat: number | null;
}

/** Latest revision of a progress record per activity and data date. */
export interface ExistingProgress {
  activityId: string;
  dataDate: IsoDate;
  revision: number;
  status: ActivityStatus;
  physicalPct: number;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
}

export interface ExistingState {
  projectId: string;
  projectCode: string;
  projectName: string;
  currentDataDate: IsoDate | null;
  wbs: ExistingWbs[];
  calendars: Array<{ id: string; code: string }>;
  subcontractors: Array<{ id: string; code: string }>;
  areas: Array<{ id: string; code: string }>;
  systems: Array<{ id: string; code: string }>;
  activities: ExistingActivity[];
  relationships: ExistingRelationship[];
  milestones: ExistingMilestone[];
  progress: ExistingProgress[];
  /** Dates of the active baseline (never modified by an import). */
  activeBaseline: { name: string; locked: boolean; dates: Map<string, { start: IsoDate; finish: IsoDate }> } | null;
  /** Hashes of files already committed, by import target. */
  committedFiles: Array<{ hash: string; target: string; batchId: string; fileName: string | null }>;
}

export function emptyExistingState(projectId: string, projectCode: string, projectName = projectCode): ExistingState {
  return {
    projectId,
    projectCode,
    projectName,
    currentDataDate: null,
    wbs: [],
    calendars: [],
    subcontractors: [],
    areas: [],
    systems: [],
    activities: [],
    relationships: [],
    milestones: [],
    progress: [],
    activeBaseline: null,
    committedFiles: [],
  };
}
