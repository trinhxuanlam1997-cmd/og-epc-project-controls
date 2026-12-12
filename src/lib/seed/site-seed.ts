/**
 * SAMPLE DATA for the reporting module (Phase 8): daily site records (weather, manhours, HSE) and
 * daily equipment for the last weeks before the data date. Fictitious data for demonstration and
 * tests. Days are CONFIRMED except one recent day left in DRAFT (to show that the reports skip
 * unconfirmed data).
 */
import { addDays, compareDates } from "@/lib/domain/dates";
import { createRandom } from "@/lib/sample-data/random";
import type { DailySiteRecordRow, EquipmentDailyRow, ManpowerUpdateRow } from "@/lib/types/database";
import type { IsoDate } from "@/lib/types/project";

export interface SiteSeedInput {
  projectId: string;
  id: (...parts: Array<string | number>) => string;
  dataDate: IsoDate;
  manpower: readonly ManpowerUpdateRow[];
  /** Contractor id of a discipline (null when none). */
  contractorOf: (discipline: string) => string | null;
  seed: number;
  days?: number;
}

export interface SiteSeed {
  daily_site_records: DailySiteRecordRow[];
  equipment_daily: EquipmentDailyRow[];
}

const EQUIPMENT: ReadonlyArray<{ type: string; description: string; discipline: string; base: number }> = [
  { type: "Mobile crane", description: "50 t", discipline: "Mechanical", base: 3 },
  { type: "Crawler crane", description: "150 t", discipline: "Structural", base: 1 },
  { type: "Excavator", description: "20 t", discipline: "Civil", base: 2 },
  { type: "Welding machine", description: "Diesel 400 A", discipline: "Piping", base: 24 },
  { type: "Man-lift", description: "18 m boom", discipline: "Electrical", base: 6 },
  { type: "Forklift", description: "5 t", discipline: "Piping", base: 3 },
  { type: "Cable pulling winch", description: "5 t", discipline: "Electrical", base: 2 },
];
const WEATHER = ["Sunny", "Sunny", "Sunny", "Cloudy", "Cloudy", "Light rain", "Heavy rain (2 h stoppage)"] as const;

export function buildSiteSeed(input: SiteSeedInput): SiteSeed {
  const rnd = createRandom(input.seed);
  const days = input.days ?? 120;
  const weekEnds = [...new Set(input.manpower.filter((m) => m.actual_headcount !== null).map((m) => m.report_date))].sort();
  const headcountWeek = (day: IsoDate): number => {
    const end = weekEnds.find((w) => compareDates(w, day) >= 0);
    if (!end || compareDates(addDays(end, -6), day) > 0) return 0;
    return input.manpower.filter((m) => m.report_date === end).reduce((s, m) => s + (m.actual_headcount ?? 0), 0);
  };
  const draftDay = addDays(input.dataDate, -2);

  const daily_site_records: DailySiteRecordRow[] = [];
  const equipment_daily: EquipmentDailyRow[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = addDays(input.dataDate, -i);
    const sunday = new Date(`${day}T00:00:00Z`).getUTCDay() === 0;
    const headcount = Math.round(headcountWeek(day) * (sunday ? 0.2 : 1));
    if (headcount === 0) continue;
    const near = rnd.next() < 0.25 ? rnd.int(1, 2) : 0;
    const firstAid = rnd.next() < 0.06 ? 1 : 0;
    const recordable = rnd.next() < 0.01 ? 1 : 0;
    const confirmed = day !== draftDay;
    const weather = WEATHER[rnd.int(0, WEATHER.length - 1)]!;
    daily_site_records.push({
      id: input.id("site-record", day),
      project_id: input.projectId,
      report_date: day,
      weather,
      manhours_worked: headcount * 10,
      lti_count: 0,
      recordable_count: recordable,
      first_aid_count: firstAid,
      near_miss_count: near,
      hse_observations: sunday ? rnd.int(0, 3) : rnd.int(6, 22),
      toolbox_talks: sunday ? 1 : rnd.int(8, 16),
      permits_issued: sunday ? rnd.int(1, 4) : rnd.int(12, 30),
      hse_remarks: recordable ? "SAMPLE DATA – medical treatment case (hand laceration), investigation in progress" : near ? "SAMPLE DATA – near miss(es) reported and closed out" : null,
      site_remarks: weather.startsWith("Heavy") ? "SAMPLE DATA – outdoor work stopped 2 h due to rain" : null,
      status: confirmed ? "CONFIRMED" : "DRAFT",
      confirmed_by: null,
      confirmed_by_name: confirmed ? "Site Manager (sample)" : null,
      confirmed_at: confirmed ? `${addDays(day, 1)}T09:00:00Z` : null,
    });
    const intensity = Math.min(1.4, Math.max(0.3, headcount / 600));
    for (const e of EQUIPMENT) {
      const planned = Math.max(1, Math.round(e.base * intensity));
      const onSite = sunday ? Math.max(0, planned - rnd.int(0, 1)) : Math.max(0, planned + rnd.int(-1, 1));
      if (onSite === 0) continue;
      const breakdown = rnd.next() < 0.12 ? 1 : 0;
      const working = sunday ? Math.round(onSite * 0.3) : Math.max(0, onSite - breakdown - rnd.int(0, Math.ceil(onSite * 0.15)));
      equipment_daily.push({
        id: input.id("equipment", day, e.type),
        project_id: input.projectId,
        report_date: day,
        equipment_type: e.type,
        description: e.description,
        subcontractor_id: input.contractorOf(e.discipline),
        planned_count: planned,
        on_site_count: onSite,
        working_count: Math.min(working, onSite - breakdown),
        breakdown_count: breakdown,
        working_hours: Math.min(working, onSite - breakdown) * (sunday ? 6 : 9),
        remarks: breakdown ? "SAMPLE DATA – unit under repair" : null,
      });
    }
  }
  return { daily_site_records, equipment_daily };
}
