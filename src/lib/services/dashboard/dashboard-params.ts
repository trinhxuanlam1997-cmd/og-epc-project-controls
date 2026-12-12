/** Dashboard filter parameters in the URL (shared by the page and the Excel export). */
import { isIsoDate } from "@/lib/domain/dates";
import type { DashboardFilter } from "@/lib/domain/dashboard/filters";
import type { Granularity } from "@/lib/domain/dashboard/timeline";

export const DASHBOARD_PARAMS = { discipline: "discipline", area: "area", contractor: "contractor", period: "period", from: "mpFrom", to: "mpTo" } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(params: Params, key: string): string | null {
  if (params instanceof URLSearchParams) return params.get(key);
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) ?? null;
}
const id = (v: string | null) => (v && UUID.test(v) ? v : null);
const date = (v: string | null) => (v && isIsoDate(v) ? v : null);

export interface DashboardParams {
  filter: DashboardFilter;
  granularity: Granularity;
  manpowerRange: { from: string | null; to: string | null };
}

/** Invalid values are ignored (treated as "all"). */
export function parseDashboardParams(params: Params): DashboardParams {
  return {
    filter: {
      disciplineId: id(get(params, DASHBOARD_PARAMS.discipline)),
      areaId: id(get(params, DASHBOARD_PARAMS.area)),
      contractorId: id(get(params, DASHBOARD_PARAMS.contractor)),
    },
    granularity: get(params, DASHBOARD_PARAMS.period) === "month" ? "MONTH" : "WEEK",
    manpowerRange: { from: date(get(params, DASHBOARD_PARAMS.from)), to: date(get(params, DASHBOARD_PARAMS.to)) },
  };
}
