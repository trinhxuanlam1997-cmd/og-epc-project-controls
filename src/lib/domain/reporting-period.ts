import type { IsoDate, Project } from "@/lib/types/project";
import { compareDates, nextWeekday, weeklyDates } from "./dates";

/** Weekly cut-off weekday used for reporting (5 = Friday). */
export const REPORTING_WEEKDAY = 5;

/**
 * Available weekly reporting (cut-off) dates for a project, newest first:
 * every Friday from the first Friday on/after project start up to the latest data date.
 */
export function reportingDatesFor(project: Pick<Project, "startDate" | "dataDate">): IsoDate[] {
  const first = nextWeekday(project.startDate, REPORTING_WEEKDAY);
  if (compareDates(first, project.dataDate) > 0) return [project.dataDate];
  return weeklyDates(first, project.dataDate).reverse();
}

/** Weekly timeline dates for charts, from the first cut-off through `end`. */
export function timelineDatesFor(startDate: IsoDate, end: IsoDate): IsoDate[] {
  return weeklyDates(nextWeekday(startDate, REPORTING_WEEKDAY), nextWeekday(end, REPORTING_WEEKDAY));
}
