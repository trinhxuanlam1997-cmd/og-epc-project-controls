import type { Constraint, IsoDate } from "@/lib/types/project";
import { compareDates } from "./dates";

export type ConstraintStatus = "Not Raised" | "Open" | "Overdue" | "Closed";

/** Status of a constraint as of the reporting date. */
export function constraintStatusAt(constraint: Constraint, reportingDate: IsoDate): ConstraintStatus {
  if (compareDates(constraint.raisedDate, reportingDate) > 0) return "Not Raised";
  if (constraint.closedDate && compareDates(constraint.closedDate, reportingDate) <= 0) return "Closed";
  return compareDates(constraint.requiredDate, reportingDate) < 0 ? "Overdue" : "Open";
}

/** Open = raised by the reporting date and not yet closed (includes overdue). */
export function isConstraintOpen(constraint: Constraint, reportingDate: IsoDate): boolean {
  const status = constraintStatusAt(constraint, reportingDate);
  return status === "Open" || status === "Overdue";
}

export function countOpenConstraints(constraints: readonly Constraint[], reportingDate: IsoDate): number {
  return constraints.filter((c) => isConstraintOpen(c, reportingDate)).length;
}
