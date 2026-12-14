import type { PlannedDatesSource } from "@/lib/types/database";

/**
 * Explains a missing or partial Planned % on the dashboard: how many weighted activities have no
 * planned dates, and why (the planned dates source of the approved weighting). Null when every
 * weighted activity has planned dates.
 */
export function plannedProgressNote(input: {
  plannedPct: number | null;
  missingPlanned: number;
  weightedActivities: number;
  source: PlannedDatesSource;
  hasActiveBaseline: boolean;
}): string | null {
  const { plannedPct, missingPlanned, weightedActivities, source, hasActiveBaseline } = input;
  if (missingPlanned <= 0) return null;
  const reason =
    source === "ACTIVE_BASELINE"
      ? hasActiveBaseline
        ? "activities not in the active baseline"
        : "the project has no active baseline (weighting uses Active baseline)"
      : "BL Start / BL Finish blank";
  if (plannedPct === null) return `No planned dates: ${reason}`;
  return `${missingPlanned} of ${weightedActivities} activities without planned dates (${reason})`;
}
