/**
 * Row types of the PostgreSQL schema in supabase/migrations (snake_case, as stored).
 * Dates are ISO "YYYY-MM-DD" strings; timestamps ISO strings; numerics as numbers.
 * Keep in sync with the migrations (the data dictionary in docs/database is generated from them).
 */

export type Uuid = string;
export type DateString = string;
export type Timestamp = string;

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------
/** Assignable project roles (legacy enum values PROJECT_ADMIN / PROJECT_CONTROL_ENGINEER / PLANNING_ENGINEER are blocked by a check). */
import type { ProjectRole } from "@/lib/domain/security/permissions";
export type { ProjectRole };
export type { Permission as AppPermission } from "@/lib/domain/security/permissions";
export type ProjectStatus = "PLANNING" | "ACTIVE" | "ON_HOLD" | "COMPLETED" | "CLOSED";
export type DbProjectPhase = "ENGINEERING" | "PROCUREMENT" | "CONSTRUCTION" | "PRE_COMMISSIONING" | "COMMISSIONING";
export type ReportingPeriodType = "DAILY" | "WEEKLY" | "MONTHLY";
export type ReportingPeriodStatus = "OPEN" | "CLOSED";
export type ImportSource = "P6_XER" | "P6_XML" | "EXCEL" | "MANUAL" | "SEED";
export type ImportTarget = "CURRENT_SCHEDULE" | "BASELINE" | "PROGRESS" | "MANPOWER" | "MASTER_DATA" | "REGISTER";
export type ImportStatus = "PENDING" | "VALIDATING" | "VALIDATED" | "FAILED" | "COMMITTED" | "ROLLED_BACK";
export type ActivityStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
export type ActivityType =
  | "TASK_DEPENDENT"
  | "RESOURCE_DEPENDENT"
  | "LEVEL_OF_EFFORT"
  | "START_MILESTONE"
  | "FINISH_MILESTONE"
  | "WBS_SUMMARY";
export type RelationshipType = "FS" | "SS" | "FF" | "SF";
export type BaselineType = "ORIGINAL" | "APPROVED" | "REVISED" | "RECOVERY";
export type BaselineStatus = "DRAFT" | "APPROVED" | "SUPERSEDED";
export type SnapshotLevel = "PROJECT" | "PHASE" | "DISCIPLINE" | "AREA" | "WBS" | "SYSTEM";
export type ManpowerCategory = "DIRECT" | "INDIRECT";
export type DbConstraintCategory =
  | "ENGINEERING"
  | "MATERIAL"
  | "PERMIT"
  | "WORKFRONT"
  | "VENDOR_DATA"
  | "MANPOWER"
  | "EQUIPMENT"
  | "OTHER";
export type DbConstraintStatus = "OPEN" | "IN_PROGRESS" | "CLOSED" | "CANCELLED";
export type PriorityLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RiskStatus = "OPEN" | "MITIGATING" | "CLOSED" | "OCCURRED";
export type RiskResponse = "AVOID" | "MITIGATE" | "TRANSFER" | "ACCEPT";
export type MilestoneType = "CONTRACTUAL" | "KEY" | "INTERNAL";
export type WeightingStatus = "DRAFT" | "APPROVED" | "SUPERSEDED";
export type ActivityWeightMethod = "BUDGET_MANHOURS" | "EQUAL" | "MANUAL";
export type WeightGroupDimension = "NONE" | "PHASE" | "WBS" | "DISCIPLINE" | "AREA" | "SYSTEM";
export type GroupWeightMethod = "DERIVED" | "MANUAL";
export type ActualProgressBasis = "PHYSICAL" | "DURATION";
export type PlannedProgressMethod = "LINEAR_CALENDAR_DAYS" | "LINEAR_WORKING_DAYS";
export type PlannedDatesSource = "ACTIVE_BASELINE" | "ACTIVITY_BL_DATES";
export type WeightLevel = "ACTIVITY" | "PHASE" | "WBS" | "DISCIPLINE" | "AREA" | "SYSTEM";

/** Columns every business table has. */
export interface Timestamps {
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

// ---------------------------------------------------------------------------
// Project management
// ---------------------------------------------------------------------------
export interface ProjectRow extends Timestamps {
  id: Uuid;
  code: string;
  name: string;
  client: string | null;
  location: string | null;
  contract_type: string | null;
  description: string | null;
  status: ProjectStatus;
  start_date: DateString;
  planned_finish_date: DateString;
  current_data_date: DateString | null;
  created_by?: Uuid | null;
}

export interface ProjectMemberRow extends Timestamps {
  project_id: Uuid;
  user_id: Uuid;
  role: ProjectRole;
}

export interface ProjectSettingsRow extends Timestamps {
  project_id: Uuid;
  progress_weighting_basis: "BUDGET_MANHOURS" | "BUDGET_COST" | "EQUAL";
  reporting_weekday: number;
  critical_float_threshold_days: number;
  near_critical_float_days: number;
  sv_warning_floor_percent: number;
  ppi_good_threshold: number;
  ppi_warning_threshold: number;
  default_calendar_id: Uuid | null;
  active_baseline_id: Uuid | null;
  /** Project logo for the reports (PNG / JPEG data URL). */
  report_logo?: string | null;
}

export interface ProjectCalendarRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  name: string;
  hours_per_day: number;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  work_week: number[];
  is_default: boolean;
  p6_calendar_id: number | null;
}

export interface CalendarExceptionRow extends Timestamps {
  id: Uuid;
  calendar_id: Uuid;
  exception_date: DateString;
  is_working: boolean;
  description: string | null;
}

export interface ReportingPeriodRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  period_type: ReportingPeriodType;
  period_start: DateString;
  period_end: DateString;
  label: string;
  status: ReportingPeriodStatus;
  closed_at: Timestamp | null;
  closed_by: Uuid | null;
}

export interface ImportBatchRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  source_type: ImportSource;
  target: ImportTarget;
  file_name: string | null;
  file_hash: string | null;
  file_size_bytes: number | null;
  data_date: DateString | null;
  status: ImportStatus;
  total_rows: number;
  valid_rows: number;
  error_count: number;
  warning_count: number;
  validation_report: unknown | null;
  notes: string | null;
  imported_by?: Uuid | null;
  started_at: Timestamp;
  completed_at: Timestamp | null;
}

// ---------------------------------------------------------------------------
// WBS and master data
// ---------------------------------------------------------------------------
export interface WbsRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  parent_id: Uuid | null;
  code: string;
  name: string;
  /** Maintained by trigger. */
  level?: number;
  /** Maintained by trigger. */
  path?: string;
  sort_order: number;
  phase: DbProjectPhase | null;
  p6_wbs_id: number | null;
}

export interface DisciplineRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  name: string;
  phase: DbProjectPhase;
  sort_order: number;
}

export type AreaType = "UNIT" | "ZONE" | "MODULE" | "AREA";

export interface AreaRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  parent_id: Uuid | null;
  area_type?: AreaType;
  code: string;
  name: string;
  description: string | null;
  sort_order: number;
}

export interface SystemRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  parent_id: Uuid | null;
  area_id: Uuid | null;
  code: string;
  name: string;
  description: string | null;
}

export interface SubcontractorRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  name: string;
  scope: string | null;
  contact_person: string | null;
  is_active: boolean;
}

// ---------------------------------------------------------------------------
// Activities and relationships
// ---------------------------------------------------------------------------
export interface ActivityRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  wbs_id: Uuid;
  activity_id: string;
  activity_name: string;
  activity_status: ActivityStatus;
  activity_type: ActivityType;
  phase: DbProjectPhase | null;
  discipline_id: Uuid | null;
  calendar_id: Uuid | null;
  original_duration: number;
  actual_duration: number | null;
  remaining_duration: number | null;
  baseline_start: DateString | null;
  baseline_finish: DateString | null;
  current_start: DateString | null;
  current_finish: DateString | null;
  actual_start: DateString | null;
  actual_finish: DateString | null;
  early_start: DateString | null;
  early_finish: DateString | null;
  late_start: DateString | null;
  late_finish: DateString | null;
  total_float: number | null;
  free_float: number | null;
  physical_percent_complete: number;
  duration_percent_complete: number;
  critical_flag_p6: boolean;
  budgeted_manhours: number;
  responsible_contractor_id: Uuid | null;
  area_id: Uuid | null;
  system_id: Uuid | null;
  p6_task_id: number | null;
  source_import_batch_id: Uuid | null;
}

export interface ActivityRelationshipRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  predecessor_activity_id: Uuid;
  successor_activity_id: Uuid;
  relationship_type: RelationshipType;
  lag: number;
  lag_calendar_id: Uuid | null;
  source_import_batch_id: Uuid | null;
}

// ---------------------------------------------------------------------------
// Baselines
// ---------------------------------------------------------------------------
export interface ScheduleBaselineRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  baseline_type: BaselineType;
  version: number;
  name: string;
  description: string | null;
  data_date: DateString;
  status: BaselineStatus;
  is_locked: boolean;
  approved_by: Uuid | null;
  approved_at: Timestamp | null;
  locked_at: Timestamp | null;
  source_import_batch_id: Uuid | null;
  created_by?: Uuid | null;
}

export interface BaselineActivityRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  baseline_id: Uuid;
  activity_ref_id: Uuid | null;
  activity_id: string;
  activity_name: string;
  wbs_code: string | null;
  activity_type: ActivityType;
  original_duration: number;
  planned_start: DateString;
  planned_finish: DateString;
  total_float: number | null;
  budgeted_manhours: number;
  physical_percent_complete: number;
}

// ---------------------------------------------------------------------------
// Progress history
// ---------------------------------------------------------------------------
export interface ProgressUpdateRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  activity_id: Uuid;
  reporting_period_id: Uuid | null;
  data_date: DateString;
  revision: number;
  activity_status: ActivityStatus;
  physical_percent_complete: number;
  actual_start: DateString | null;
  actual_finish: DateString | null;
  remaining_duration: number | null;
  import_batch_id: Uuid | null;
  remarks: string | null;
  entered_by?: Uuid | null;
}

export interface ProgressSnapshotRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  reporting_period_id: Uuid;
  data_date: DateString;
  level: SnapshotLevel;
  group_key: string;
  group_name: string;
  baseline_id: Uuid | null;
  planned_percent: number;
  actual_percent: number;
  forecast_percent: number | null;
  budgeted_manhours: number;
  earned_manhours: number;
  import_batch_id: Uuid | null;
  weighting_config_id?: Uuid | null;
  total_weight?: number | null;
  calculated_by?: Uuid | null;
  calculated_at?: Timestamp | null;
}

export interface ProgressWeightingConfigRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  version: number;
  name: string;
  description: string | null;
  status: WeightingStatus;
  activity_weight_method: ActivityWeightMethod;
  group_dimension: WeightGroupDimension;
  group_wbs_level: number | null;
  group_weight_method: GroupWeightMethod;
  actual_progress_basis: ActualProgressBasis;
  planned_progress_method: PlannedProgressMethod;
  planned_dates_source: PlannedDatesSource;
  approved_by: Uuid | null;
  approved_by_name?: string | null;
  approved_at: Timestamp | null;
  created_by?: Uuid | null;
}

export interface ProgressWeightRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  config_id: Uuid;
  level: WeightLevel;
  ref_key: string;
  weight: number;
}

// ---------------------------------------------------------------------------
// Manpower and registers
// ---------------------------------------------------------------------------
export interface ManpowerUpdateRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  report_date: DateString;
  reporting_period_id: Uuid | null;
  discipline_id: Uuid | null;
  area_id: Uuid | null;
  subcontractor_id: Uuid | null;
  category: ManpowerCategory;
  planned_headcount: number;
  actual_headcount: number | null;
  forecast_headcount?: number | null;
  required_headcount?: number | null;
  overtime_hours?: number | null;
  actual_manhours: number | null;
  import_batch_id: Uuid | null;
  remarks: string | null;
}

export interface ConstraintRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  title: string;
  description: string | null;
  category: DbConstraintCategory;
  status: DbConstraintStatus;
  priority: PriorityLevel;
  activity_id: Uuid | null;
  discipline_id: Uuid | null;
  area_id: Uuid | null;
  owner: string | null;
  raised_date: DateString;
  required_date: DateString;
  closed_date: DateString | null;
  resolution: string | null;
  target_clearance_date?: DateString | null;
  created_by?: Uuid | null;
}

export interface RiskRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  cause: string | null;
  effect: string | null;
  probability: number;
  impact: number;
  /** Generated: probability × impact. */
  risk_score?: number;
  status: RiskStatus;
  response_strategy: RiskResponse | null;
  mitigation_plan: string | null;
  owner: string | null;
  activity_id: Uuid | null;
  discipline_id: Uuid | null;
  area_id: Uuid | null;
  identified_date: DateString;
  target_date: DateString | null;
  closed_date: DateString | null;
  schedule_impact_days: number | null;
  cost_impact: number | null;
  created_by?: Uuid | null;
}

export interface MilestoneRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  name: string;
  description: string | null;
  phase: DbProjectPhase | null;
  milestone_type: MilestoneType;
  activity_id: Uuid | null;
  baseline_date: DateString;
  forecast_date: DateString | null;
  actual_date: DateString | null;
  weight_percent: number | null;
  sort_order: number;
}

export interface AuditLogRow {
  id: number;
  project_id: Uuid | null;
  table_name: string;
  record_id: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_fields: string[] | null;
  changed_by: Uuid | null;
  changed_at: Timestamp;
}

export type QuantityUom = "DI" | "INCH_DIA" | "TON" | "METER" | "LOT" | "NOS" | "M3" | "WELD";
export type WorkfrontCondition = "IFC_DRAWING" | "MATERIAL" | "WORK_PERMIT" | "SCAFFOLDING" | "EQUIPMENT" | "HSE_CLEARANCE" | "ACCESS" | "INTERFACE";
export type ReadinessStatus = "READY" | "NOT_READY" | "NOT_APPLICABLE";
export type RecoveryStatus = "PROPOSED" | "APPROVED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface ConstructionQuantityRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  activity_id: Uuid;
  code: string;
  description: string;
  uom: QuantityUom;
  planned_quantity: number;
  norm_manhours_per_unit: number | null;
}

export interface QuantityProgressRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  quantity_id: Uuid;
  report_date: DateString;
  quantity: number;
  manhours: number | null;
  remarks: string | null;
}

export interface WorkfrontCheckRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  activity_id: Uuid;
  condition: WorkfrontCondition;
  status: ReadinessStatus;
  required_date: DateString | null;
  ready_date: DateString | null;
  responsible: string | null;
  remarks: string | null;
}

export interface ConstraintActivityRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  constraint_id: Uuid;
  activity_id: Uuid;
}

export interface RecoveryActionRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  code: string;
  activity_id: Uuid | null;
  wbs_id: Uuid | null;
  action: string;
  original_finish: DateString;
  revised_finish: DateString;
  required_manpower: number | null;
  required_equipment: string | null;
  target_productivity: number | null;
  productivity_uom: QuantityUom | null;
  responsible: string;
  status: RecoveryStatus;
  due_date: DateString | null;
  approved_by: Uuid | null;
  approved_by_name: string | null;
  approved_at: Timestamp | null;
  remarks: string | null;
}

export type SiteRecordStatus = "DRAFT" | "CONFIRMED";
export type ReportType = "DAILY" | "WEEKLY" | "MONTHLY";
export type ReportStatus = "DRAFT" | "REVIEWED" | "APPROVED" | "REJECTED";

export interface DailySiteRecordRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  report_date: DateString;
  weather: string | null;
  manhours_worked: number;
  lti_count: number;
  recordable_count: number;
  first_aid_count: number;
  near_miss_count: number;
  hse_observations: number;
  toolbox_talks: number;
  permits_issued: number;
  hse_remarks: string | null;
  site_remarks: string | null;
  status: SiteRecordStatus;
  confirmed_by: Uuid | null;
  confirmed_by_name: string | null;
  confirmed_at: Timestamp | null;
}

export interface EquipmentDailyRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  report_date: DateString;
  equipment_type: string;
  description: string | null;
  subcontractor_id: Uuid | null;
  planned_count: number;
  on_site_count: number;
  working_count: number;
  breakdown_count: number;
  working_hours: number | null;
  remarks: string | null;
}

export type MaterialCategory = "PIPE" | "FITTING" | "VALVE" | "FLANGE_BOLTING" | "STEEL" | "CABLE" | "INSTRUMENT" | "EQUIPMENT" | "CIVIL" | "BULK" | "OTHER";
export type MaterialUom = "NOS" | "SET" | "METER" | "KG" | "TON" | "M2" | "M3" | "LOT" | "DI";
export type MaterialTransactionKind = "RECEIPT" | "ISSUE" | "RETURN";

export interface MaterialItemRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  activity_id: Uuid;
  code: string;
  description: string;
  category: MaterialCategory;
  uom: MaterialUom;
  required_quantity: number;
  need_date: DateString | null;
  supplier: string | null;
  po_number: string | null;
  po_date: DateString | null;
  eta: DateString | null;
  remarks: string | null;
}

export interface MaterialTransactionRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  material_id: Uuid;
  kind: MaterialTransactionKind;
  transaction_date: DateString;
  quantity: number;
  reference: string | null;
  remarks: string | null;
  reverses_id: Uuid | null;
  entered_by: Uuid | null;
}

export type RiskActionStatus = "OPEN" | "IN_PROGRESS" | "DONE" | "CANCELLED";

export interface RiskReviewRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  risk_id: Uuid;
  review_date: DateString;
  probability: number;
  impact: number;
  risk_score?: number;
  status: RiskStatus;
  schedule_impact_days: number | null;
  cost_impact: number | null;
  notes: string | null;
  reviewed_by: Uuid | null;
  reviewed_by_name: string | null;
}

export interface RiskActionRow extends Timestamps {
  id: Uuid;
  project_id: Uuid;
  risk_id: Uuid;
  action: string;
  owner: string;
  due_date: DateString;
  status: RiskActionStatus;
  completed_date: DateString | null;
  remarks: string | null;
}

/** Table name → row type (for generic helpers such as the seed writer). */
export interface DatabaseTables {
  projects: ProjectRow;
  project_members: ProjectMemberRow;
  project_settings: ProjectSettingsRow;
  project_calendars: ProjectCalendarRow;
  calendar_exceptions: CalendarExceptionRow;
  reporting_periods: ReportingPeriodRow;
  import_batches: ImportBatchRow;
  wbs: WbsRow;
  disciplines: DisciplineRow;
  areas: AreaRow;
  systems: SystemRow;
  subcontractors: SubcontractorRow;
  activities: ActivityRow;
  activity_relationships: ActivityRelationshipRow;
  schedule_baselines: ScheduleBaselineRow;
  baseline_activities: BaselineActivityRow;
  progress_updates: ProgressUpdateRow;
  progress_snapshots: ProgressSnapshotRow;
  progress_weighting_configs: ProgressWeightingConfigRow;
  progress_weights: ProgressWeightRow;
  manpower_updates: ManpowerUpdateRow;
  constraints: ConstraintRow;
  risks: RiskRow;
  milestones: MilestoneRow;
  audit_log: AuditLogRow;
  construction_quantities: ConstructionQuantityRow;
  quantity_progress: QuantityProgressRow;
  workfront_checks: WorkfrontCheckRow;
  constraint_activities: ConstraintActivityRow;
  recovery_actions: RecoveryActionRow;
  daily_site_records: DailySiteRecordRow;
  equipment_daily: EquipmentDailyRow;
  material_items: MaterialItemRow;
  material_transactions: MaterialTransactionRow;
  risk_reviews: RiskReviewRow;
  risk_actions: RiskActionRow;
}

export type TableName = keyof DatabaseTables;
