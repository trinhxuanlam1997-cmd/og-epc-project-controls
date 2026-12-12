import type { Activity, IsoDate } from "@/lib/types/project";
import { currentPercentAt, plannedPercentAt } from "./activity-snapshot";
import { cumulativeProgressAt } from "./s-curve";
import { scheduleVariance } from "./progress";

export interface GroupProgress {
  key: string;
  activityCount: number;
  /** Sum of budgeted man-hours in the group. */
  weight: number;
  /** Share of the total weight across all groups, %. */
  weightShare: number;
  planned: number;
  actual: number;
  variance: number;
}

/**
 * Groups activities by `keyOf` and computes weighted planned/actual progress per group.
 * Groups are returned in the order given by `order` (unknown keys are appended alphabetically).
 */
export function progressByGroup(
  activities: readonly Activity[],
  keyOf: (activity: Activity) => string,
  reportingDate: IsoDate,
  order: readonly string[] = [],
): GroupProgress[] {
  const groups = new Map<string, Activity[]>();
  for (const activity of activities) {
    const key = keyOf(activity);
    const list = groups.get(key);
    if (list) list.push(activity);
    else groups.set(key, [activity]);
  }

  const totalWeight = activities.reduce((sum, a) => sum + a.budgetManhours, 0);
  const rank = (key: string) => {
    const idx = order.indexOf(key);
    return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
  };

  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([key, list]) => {
      const weight = list.reduce((sum, a) => sum + a.budgetManhours, 0);
      const planned = cumulativeProgressAt(list, reportingDate, plannedPercentAt);
      const actual = cumulativeProgressAt(list, reportingDate, currentPercentAt);
      return {
        key,
        activityCount: list.length,
        weight,
        weightShare: totalWeight === 0 ? 0 : (weight / totalWeight) * 100,
        planned,
        actual,
        variance: scheduleVariance(planned, actual),
      };
    });
}
