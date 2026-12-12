import type { IsoDate, Activity } from "@/lib/types/project";
import { snapshotActivity, type ActivitySnapshot } from "./activity-snapshot";

export interface FloatBucket {
  label: string;
  /** Inclusive lower bound (days); null = unbounded. */
  min: number | null;
  /** Inclusive upper bound (days); null = unbounded. */
  max: number | null;
  count: number;
}

export const FLOAT_BUCKETS: ReadonlyArray<Omit<FloatBucket, "count">> = [
  { label: "< 0 d", min: null, max: -1 },
  { label: "0 d", min: 0, max: 0 },
  { label: "1–10 d", min: 1, max: 10 },
  { label: "11–20 d", min: 11, max: 20 },
  { label: "21–30 d", min: 21, max: 30 },
  { label: "> 30 d", min: 31, max: null },
];

/** Distribution of current total float for activities that are not yet complete. */
export function floatDistribution(activities: readonly Activity[], reportingDate: IsoDate): FloatBucket[] {
  const open = activities.map((a) => snapshotActivity(a, reportingDate)).filter((s) => s.status !== "Completed");
  return FLOAT_BUCKETS.map((bucket) => ({
    ...bucket,
    count: open.filter(
      (s) => (bucket.min === null || s.totalFloat >= bucket.min) && (bucket.max === null || s.totalFloat <= bucket.max),
    ).length,
  }));
}

/**
 * Critical (incomplete, float at/below threshold) activities, most negative float first,
 * then earliest current finish.
 */
export function criticalActivities(activities: readonly Activity[], reportingDate: IsoDate): ActivitySnapshot[] {
  return activities
    .map((a) => snapshotActivity(a, reportingDate))
    .filter((s) => s.isCritical)
    .sort((a, b) => a.totalFloat - b.totalFloat || a.activity.currentFinish.localeCompare(b.activity.currentFinish));
}
