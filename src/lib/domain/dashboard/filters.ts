/** Dashboard filters shared by KPIs, S-curve, breakdowns, manpower and constraints. */
import type { EngineActivity } from "../progress-engine/types";

export interface DashboardFilter {
  disciplineId: string | null;
  /** Any area level (unit / zone / module / area): matches the area and everything below it. */
  areaId: string | null;
  contractorId: string | null;
}

export const NO_FILTER: DashboardFilter = { disciplineId: null, areaId: null, contractorId: null };

export function isFiltered(f: DashboardFilter): boolean {
  return Boolean(f.disciplineId || f.areaId || f.contractorId);
}

export function activityMatches(a: EngineActivity, f: DashboardFilter): boolean {
  if (f.disciplineId && a.discipline?.id !== f.disciplineId) return false;
  if (f.contractorId && a.contractor?.id !== f.contractorId) return false;
  if (f.areaId && !(a.areaAncestors ?? []).some((x) => x.id === f.areaId)) return false;
  return true;
}

/** Record carrying discipline / area / contractor (manpower rows, constraints). */
export interface DimensionRecord {
  disciplineId: string | null;
  areaId: string | null;
  contractorId: string | null;
}

/**
 * `areaParents` maps an area id to its parent id (to match records booked on a child area when the
 * filter selects a zone).
 */
export function recordMatches(r: DimensionRecord, f: DashboardFilter, areaParents: ReadonlyMap<string, string | null>): boolean {
  if (f.disciplineId && r.disciplineId !== f.disciplineId) return false;
  if (f.contractorId && r.contractorId !== f.contractorId) return false;
  if (f.areaId) {
    let current = r.areaId;
    for (let guard = 0; current && guard < 20; guard++) {
      if (current === f.areaId) return true;
      current = areaParents.get(current) ?? null;
    }
    return false;
  }
  return true;
}
