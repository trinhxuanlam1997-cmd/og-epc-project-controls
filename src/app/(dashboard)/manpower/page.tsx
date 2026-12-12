import { ManpowerForecastChart } from "@/components/charts/manpower-forecast-chart";
import { SmallTable } from "@/components/modules/construction/construction-dashboard";
import { loadConstruction } from "@/components/modules/construction/load";
import { ManpowerEntry } from "@/components/modules/construction/manpower-entry";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import type { PageProps } from "@/components/modules/module-page";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { formatDate, formatNumber } from "@/lib/format";
import type { ManpowerGroupTotals } from "@/lib/domain/construction/registers";

export const dynamic = "force-dynamic";

const groupRows = (list: ManpowerGroupTotals[]) =>
  list.map((g) => [g.label, formatNumber(g.planned), formatNumber(g.actual), formatNumber(g.required), g.shortage > 0 ? <span key="s" className="font-semibold text-critical">{formatNumber(g.shortage)}</span> : "0", formatNumber(g.overtimeHours)]);

export default async function ManpowerPage({ searchParams }: PageProps) {
  const load = await loadConstruction(await searchParams);
  return (
    <ConstructionPageFrame title="Manpower Management" description="Planned, actual and required manpower, shortage and overtime by discipline and contractor." load={load}>
      {(data) => {
        const t = data.manpower.totals;
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <KpiCard label="Planned" value={t ? formatNumber(t.planned) : "—"} detail={data.manpower.latestDate ? `Persons on ${formatDate(data.manpower.latestDate)}` : "No record"} />
              <KpiCard label="Actual" value={t ? formatNumber(t.actual) : "—"} detail="Persons" health={t && t.actual < t.planned ? "warning" : "good"} />
              <KpiCard label="Required" value={t ? formatNumber(t.required) : "—"} detail="Required, else planned" />
              <KpiCard label="Shortage" value={t ? formatNumber(t.shortage) : "—"} detail="Required − actual" health={t && t.shortage > 0 ? "critical" : "good"} />
              <KpiCard label="Overtime" value={t ? `${formatNumber(t.overtimeHours)} h` : "—"} detail="On the latest report date" />
            </div>
            {data.project.canEdit && (
              <SectionCard title="Manpower entry" description="One record per date, discipline, contractor and area.">
                <ManpowerEntry data={data} />
              </SectionCard>
            )}
            <SectionCard title="Manpower Histogram" description="Persons per week: actual to the data date, forecast after, planned line.">
              {data.manpower.histogram.length && data.project.dataDate ? <ManpowerForecastChart points={data.manpower.histogram} dataDate={data.project.dataDate} monthly={false} fileName={`${data.project.code}_manpower`} /> : <NoData message="No manpower recorded yet." />}
            </SectionCard>
            <div className="grid gap-4 xl:grid-cols-2">
              <SectionCard title={`Manpower by Discipline – ${formatDate(data.manpower.latestDate)}`} description="Shortage is summed per record (date × discipline × contractor × area): a surplus in one area does not offset a shortage in another.">
                <SmallTable headers={["Discipline", "Planned", "Actual", "Required", "Shortage", "Overtime (h)"]} rows={groupRows(data.manpower.byDiscipline)} />
              </SectionCard>
              <SectionCard title={`Manpower by Contractor – ${formatDate(data.manpower.latestDate)}`} description="Persons on the latest report date; overtime in hours.">
                <SmallTable headers={["Contractor", "Planned", "Actual", "Required", "Shortage", "Overtime (h)"]} rows={groupRows(data.manpower.byContractor)} />
              </SectionCard>
            </div>
          </div>
        );
      }}
    </ConstructionPageFrame>
  );
}
