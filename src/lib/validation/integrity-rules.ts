/**
 * Data integrity rule catalogue shared by the TypeScript validator (pre-write checks for imports)
 * and the database (constraints, triggers and app.check_schedule_integrity).
 */
export type IntegrityRuleCode =
  | "DUPLICATE_ACTIVITY_ID"
  | "MISSING_WBS"
  | "DUPLICATE_WBS_CODE"
  | "CIRCULAR_WBS"
  | "MISSING_PREDECESSOR"
  | "MISSING_SUCCESSOR"
  | "UNKNOWN_RELATIONSHIP_ACTIVITY"
  | "SELF_RELATIONSHIP"
  | "INVALID_RELATIONSHIP_TYPE"
  | "DUPLICATE_RELATIONSHIP"
  | "CIRCULAR_RELATIONSHIP"
  | "INVALID_ACTIVITY_DATES"
  | "INVALID_PERCENTAGE"
  | "INVALID_DURATION";

export type IssueSeverity = "ERROR" | "WARNING";

export interface IntegrityRule {
  code: IntegrityRuleCode;
  severity: IssueSeverity;
  description: string;
  /** How the database enforces / reports the rule. */
  databaseEnforcement: string;
}

export const INTEGRITY_RULES: Record<IntegrityRuleCode, IntegrityRule> = {
  DUPLICATE_ACTIVITY_ID: {
    code: "DUPLICATE_ACTIVITY_ID",
    severity: "ERROR",
    description: "Activity ID must be unique within a project (also case/space-insensitive).",
    databaseEnforcement: "unique (project_id, activity_id); case-insensitive duplicates reported by app.check_schedule_integrity",
  },
  MISSING_WBS: {
    code: "MISSING_WBS",
    severity: "ERROR",
    description: "Every activity must belong to an existing WBS node of the same project; WBS parents must exist.",
    databaseEnforcement: "activities.wbs_id NOT NULL + composite FK (project_id, wbs_id); wbs parent composite FK",
  },
  DUPLICATE_WBS_CODE: {
    code: "DUPLICATE_WBS_CODE",
    severity: "ERROR",
    description: "WBS code must be unique within a project.",
    databaseEnforcement: "unique (project_id, code) on wbs",
  },
  CIRCULAR_WBS: {
    code: "CIRCULAR_WBS",
    severity: "ERROR",
    description: "A WBS node cannot be its own ancestor.",
    databaseEnforcement: "trigger app.wbs_maintain_hierarchy",
  },
  MISSING_PREDECESSOR: {
    code: "MISSING_PREDECESSOR",
    severity: "WARNING",
    description: "Activity has no predecessor (open start). Start milestones and LOE are exempt.",
    databaseEnforcement: "reported by app.check_schedule_integrity",
  },
  MISSING_SUCCESSOR: {
    code: "MISSING_SUCCESSOR",
    severity: "WARNING",
    description: "Activity has no successor (open end). Finish milestones and LOE are exempt.",
    databaseEnforcement: "reported by app.check_schedule_integrity",
  },
  UNKNOWN_RELATIONSHIP_ACTIVITY: {
    code: "UNKNOWN_RELATIONSHIP_ACTIVITY",
    severity: "ERROR",
    description: "Relationship refers to a predecessor or successor that does not exist in the project.",
    databaseEnforcement: "composite FKs (project_id, predecessor/successor_activity_id)",
  },
  SELF_RELATIONSHIP: {
    code: "SELF_RELATIONSHIP",
    severity: "ERROR",
    description: "An activity cannot be its own predecessor.",
    databaseEnforcement: "check (predecessor_activity_id <> successor_activity_id)",
  },
  INVALID_RELATIONSHIP_TYPE: {
    code: "INVALID_RELATIONSHIP_TYPE",
    severity: "ERROR",
    description: "Relationship type must be FS, SS, FF or SF.",
    databaseEnforcement: "enum public.relationship_type",
  },
  DUPLICATE_RELATIONSHIP: {
    code: "DUPLICATE_RELATIONSHIP",
    severity: "ERROR",
    description: "Only one relationship is allowed between the same predecessor and successor.",
    databaseEnforcement: "unique (project_id, predecessor_activity_id, successor_activity_id)",
  },
  CIRCULAR_RELATIONSHIP: {
    code: "CIRCULAR_RELATIONSHIP",
    severity: "ERROR",
    description: "Schedule logic must not contain loops.",
    databaseEnforcement: "trigger app.prevent_relationship_cycle; re-checked by app.check_schedule_integrity",
  },
  INVALID_ACTIVITY_DATES: {
    code: "INVALID_ACTIVITY_DATES",
    severity: "ERROR",
    description:
      "Finish before start, actual finish without actual start, actual dates after the data date, or status inconsistent with actual dates.",
    databaseEnforcement: "check constraints on activities / progress_updates; actuals vs data date in app.check_schedule_integrity",
  },
  INVALID_PERCENTAGE: {
    code: "INVALID_PERCENTAGE",
    severity: "ERROR",
    description: "Percent complete must be a number between 0 and 100.",
    databaseEnforcement: "check (… between 0 and 100)",
  },
  INVALID_DURATION: {
    code: "INVALID_DURATION",
    severity: "ERROR",
    description: "Durations and budgets cannot be negative; milestones have zero duration.",
    databaseEnforcement: "check constraints on activities",
  },
};
