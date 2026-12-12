import { isIsoDate } from "@/lib/domain/dates";
import type { IsoDate } from "@/lib/types/project";

export const PROJECT_PARAM = "project";
export const DATE_PARAM = "date";

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

export interface ProjectOption {
  /** Value used in the URL (the project code). */
  id: string;
  code: string;
  name: string;
  /** Reporting dates, newest first. */
  reportingDates: IsoDate[];
  /** Database id of the project (database projects). */
  dbId?: string;
  /** Project loaded from the SAMPLE DATA seed. */
  isSample?: boolean;
}

export interface Selection {
  project: ProjectOption;
  reportingDate: IsoDate;
}

function firstValue(value: string | string[] | null | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

/**
 * Resolves the selected project and reporting date from URL parameters.
 * Unknown project ids fall back to the first project; invalid or unavailable dates fall back to
 * the latest reporting date of the selected project. Returns null when there are no projects.
 */
export function resolveSelection(
  options: readonly ProjectOption[],
  projectParam: string | string[] | null | undefined,
  dateParam: string | string[] | null | undefined,
): Selection | null {
  const first = options[0];
  if (!first) return null;
  const projectId = firstValue(projectParam);
  const project = options.find((p) => p.id === projectId) ?? first;

  const date = firstValue(dateParam);
  const latest = project.reportingDates[0];
  if (!latest) return null;
  const reportingDate = date && isIsoDate(date) && project.reportingDates.includes(date) ? date : latest;
  return { project, reportingDate };
}

/** Builds a query string that keeps the current selection when navigating between modules. */
export function selectionQuery(selection: { projectId: string; reportingDate: IsoDate }): string {
  const params = new URLSearchParams({ [PROJECT_PARAM]: selection.projectId, [DATE_PARAM]: selection.reportingDate });
  return `?${params.toString()}`;
}
