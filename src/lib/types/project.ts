/** ISO calendar date string, "YYYY-MM-DD" (no time component). */
export type IsoDate = string;

export type ProjectPhase =
  | "ENGINEERING"
  | "PROCUREMENT"
  | "CONSTRUCTION"
  | "PRE_COMMISSIONING"
  | "COMMISSIONING";

export type Discipline =
  | "Engineering"
  | "Procurement"
  | "Civil"
  | "Structural"
  | "Mechanical"
  | "Piping"
  | "Electrical"
  | "Instrument"
  | "Pre-commissioning"
  | "Commissioning";

export interface Project {
  id: string;
  code: string;
  name: string;
  client: string;
  location: string;
  contractType: string;
  description: string;
  startDate: IsoDate;
  plannedFinishDate: IsoDate;
  /** Latest data date (cut-off) available for this project. */
  dataDate: IsoDate;
  areas: Area[];
}

export interface Area {
  code: string;
  name: string;
}

/**
 * Schedule activity as stored (baseline dates + current schedule inputs).
 * In later phases these come from Primavera P6 imports; in Phase 1 from SAMPLE DATA.
 */
export interface Activity {
  id: string;
  name: string;
  discipline: Discipline;
  phase: ProjectPhase;
  areaCode: string;
  /** Weighting basis (budgeted man-hours). */
  budgetManhours: number;
  plannedStart: IsoDate;
  plannedFinish: IsoDate;
  /** Current schedule start (actual if <= data date, otherwise forecast). */
  currentStart: IsoDate;
  /** Current schedule finish (actual if <= data date, otherwise forecast). */
  currentFinish: IsoDate;
  /** Total float in the baseline schedule, in calendar days. */
  baselineTotalFloat: number;
  /** Planned peak headcount while the activity is in progress. */
  plannedHeadcount: number;
  /** Current (actual / forecast) headcount while the activity is in progress. */
  currentHeadcount: number;
}

export interface Milestone {
  id: string;
  name: string;
  phase: ProjectPhase;
  baselineDate: IsoDate;
  /** Current schedule date (actual if <= reporting date, otherwise forecast). */
  currentDate: IsoDate;
}

export type ConstraintCategory =
  | "Engineering"
  | "Material"
  | "Permit"
  | "Workfront"
  | "Vendor Data"
  | "Manpower"
  | "Equipment";

export interface Constraint {
  id: string;
  title: string;
  category: ConstraintCategory;
  discipline: Discipline;
  areaCode: string;
  owner: string;
  raisedDate: IsoDate;
  requiredDate: IsoDate;
  closedDate: IsoDate | null;
}

/** All schedule-related data for one project. */
export interface ProjectDataset {
  project: Project;
  activities: Activity[];
  milestones: Milestone[];
  constraints: Constraint[];
}
