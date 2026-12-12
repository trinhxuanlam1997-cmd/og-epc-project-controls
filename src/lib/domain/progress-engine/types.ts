/** Inputs and outputs of the progress calculation engine (pure, no I/O). */
import type {
  ActivityStatus,
  ActivityType,
  ActivityWeightMethod,
  ActualProgressBasis,
  GroupWeightMethod,
  PlannedDatesSource,
  PlannedProgressMethod,
  WeightGroupDimension,
  WeightLevel,
  WeightingStatus,
} from "@/lib/types/database";
import type { IsoDate, ProjectPhase } from "@/lib/types/project";

export interface WeightingConfig {
  id: string;
  version: number;
  name: string;
  status: WeightingStatus;
  activityWeightMethod: ActivityWeightMethod;
  groupDimension: WeightGroupDimension;
  /** WBS level used as group (1 = first level below the project root) when groupDimension = WBS. */
  groupWbsLevel: number | null;
  groupWeightMethod: GroupWeightMethod;
  actualProgressBasis: ActualProgressBasis;
  plannedProgressMethod: PlannedProgressMethod;
  plannedDatesSource: PlannedDatesSource;
  approvedAt: string | null;
}

export interface ManualWeight {
  level: WeightLevel;
  /** Activity / WBS / discipline / area / system id, or the phase name. */
  refKey: string;
  weight: number;
}

export interface GroupRef {
  id: string;
  code: string;
  name: string;
}

export interface EngineCalendar {
  workWeek: number[];
  holidays: IsoDate[];
}

/** Activity as the engine needs it (current schedule values as of the project's data date). */
export interface EngineActivity {
  uuid: string;
  activityId: string;
  name: string;
  type: ActivityType;
  status: ActivityStatus;
  phase: ProjectPhase | null;
  /** WBS nodes from the first level below the project root down to the activity's node. */
  wbsPath: GroupRef[];
  discipline: GroupRef | null;
  area: GroupRef | null;
  system: GroupRef | null;
  calendar: EngineCalendar | null;
  originalDuration: number;
  remainingDuration: number | null;
  /** Active baseline dates (null when the activity is not in the active baseline). */
  baselineStart: IsoDate | null;
  baselineFinish: IsoDate | null;
  /** BL Start / BL Finish columns of the activity (P6 source). */
  blStart: IsoDate | null;
  blFinish: IsoDate | null;
  currentStart: IsoDate | null;
  currentFinish: IsoDate | null;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  physicalPct: number;
  /** Duration % Complete as reported (P6); kept separate from Physical %. */
  durationPct: number;
  budgetedManhours: number;
  totalFloat: number | null;
  /** Critical flag exported from P6 (source field). */
  criticalFlagP6?: boolean;
  /** Responsible contractor. */
  contractor?: GroupRef | null;
  /** The activity's area and its parents (nearest first), with their area type. */
  areaAncestors?: Array<GroupRef & { areaType: string }>;
  /** The activity's system and its parents (nearest first). */
  systemAncestors?: GroupRef[];
}

/** Progress of an activity recorded at a data date (latest revision). */
export interface ProgressRecord {
  activityUuid: string;
  dataDate: IsoDate;
  status: ActivityStatus;
  physicalPct: number;
  actualStart: IsoDate | null;
  actualFinish: IsoDate | null;
  remainingDuration: number | null;
}

export type FindingSeverity = "ERROR" | "WARNING";

export interface Finding {
  severity: FindingSeverity;
  code: string;
  message: string;
  activityId?: string;
  groupKey?: string;
}

/** Activities that never carry progress weight (they have no work content). */
export const UNWEIGHTED_TYPES: ReadonlySet<ActivityType> = new Set(["START_MILESTONE", "FINISH_MILESTONE", "LEVEL_OF_EFFORT", "WBS_SUMMARY"]);

export const PHASE_ORDER: readonly ProjectPhase[] = ["ENGINEERING", "PROCUREMENT", "CONSTRUCTION", "PRE_COMMISSIONING", "COMMISSIONING"];

export const PHASE_LABEL: Record<ProjectPhase, string> = {
  ENGINEERING: "Engineering",
  PROCUREMENT: "Procurement",
  CONSTRUCTION: "Construction",
  PRE_COMMISSIONING: "Pre-commissioning",
  COMMISSIONING: "Commissioning",
};
