/** Advanced progress dashboard (rendering only — values come from the dashboard service). */
import { Activity, CalendarCheck, CircleAlert, Flag, Gauge, ListChecks, Target, Timer, TrendingUp, TriangleAlert, Users } from "lucide-react";
import { ManpowerForecastChart } from "@/components/charts/manpower-forecast-chart";
import { PlannedActualChart } from "@/components/charts/planned-actual-chart";
import { ProgressSCurveChart } from "@/components/charts/progress-s-curve-chart";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ppiHealth, scheduleVarianceHealth } from "@/lib/domain/kpis";
import type { MilestoneReportStatus } from "@/lib/domain/schedule-reports";
import { formatDate, formatIndex, formatNumber, formatPercent, formatSignedPercent } from "@/lib/format";
import { AREA_LEVELS, type DashboardData } from "@/lib/services/dashboard/dashboard-service";
import { fileNamePart } from "@/lib/exporters/excel-writer";
import { cn } from "@/lib/utils";
import { Notice } from "../data-import/controls";
import { AreaProgressTabs } from "./area-progress-tabs";

const MILESTONE_STYLE: Record<MilestoneReportStatus, string> = {
  ACHIEVED: "bg-success text-white",
  ACHIEVED_LATE: "bg-warning text-white",
  ON_TRACK: "bg-success/15 text-success",
  DELAYED: "bg-warning/15 text-warning",
  OVERDUE: "bg-critical text-white",
  NO_FORECAST: "bg-muted text-muted-foreground",
};

const PPI_NOTE: Record<DashboardData["kpis"]["ppiStatus"], string> = {
  CALCULATED: "Actual ÷ Planned",
  NOTHING_PLANNED: "Planned = 0: not defined",
  PROGRESS_BEFORE_PLAN: "Progress before plan",
  NOT_AVAILABLE: "Not available",
};

function signedDays(d: number | null) {
  return d === null ? "—" : `${d > 0 ? "+" : ""}${d} d`;
}

export function ProgressDashboardView({ data }: { data: DashboardData }) {
  const { kpis: k, dataDate } = data;
  const file = fileNamePart(`${data.project.code}_${dataDate ?? ""}`);
  const filterNote = data.filtered ? "Filtered selection" : "Whole project";

  if (!dataDate) {
    return <NoData message="The project has no data date yet. Import a schedule in Data Import to start reporting." />;
  }

  return (
    <div className="space-y-4">
      {data.progressMessage && (
        <Notice tone="warning">
          <span className="font-semibold">Progress figures are not shown.</span> {data.progressMessage}{" "}
          {data.progressMessage.includes("weighting") && "Configure and approve the weighting in Schedule Management → Weighting Configuration."}
        </Notice>
      )}
      {!data.isLatestDataDate && <Notice tone="info">Earlier data date: progress, manpower, constraints and milestones are shown as known at {formatDate(dataDate)}.</Notice>}

      <section aria-label="Executive KPIs" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Planned Progress" value={formatPercent(k.plannedPct, 1)} detail={k.plannedNote ?? `Baseline · ${filterNote}`} icon={Target} />
        <KpiCard label="Actual Progress" value={formatPercent(k.actualPct, 1)} detail={data.weighting ? `Weighting v${data.weighting.version}` : "No approved weighting"} icon={TrendingUp} />
        <KpiCard label="Forecast Progress" value={formatPercent(k.forecast?.pct ?? null, 1)} detail={k.forecast ? `Forecast at ${formatDate(k.forecast.date)}` : "—"} icon={Timer} />
        <KpiCard
          label="Schedule Variance"
          value={k.scheduleVariance === null ? "—" : formatSignedPercent(k.scheduleVariance, 1)}
          detail="Actual − Planned (pts)"
          health={k.scheduleVariance === null ? "neutral" : scheduleVarianceHealth(k.scheduleVariance)}
          icon={Activity}
        />
        <KpiCard label="PPI" value={k.ppi === null ? (k.ppiStatus === "NOT_AVAILABLE" ? "—" : "n/a") : formatIndex(k.ppi)} detail={PPI_NOTE[k.ppiStatus]} health={ppiHealth(k.ppi)} icon={Gauge} />
        <KpiCard label="Total Activities" value={formatNumber(k.totalActivities)} detail={filterNote} icon={ListChecks} />
        <KpiCard label="Completed Activities" value={formatNumber(k.completedActivities)} detail={k.totalActivities ? `${((k.completedActivities / k.totalActivities) * 100).toFixed(0)} % of activities` : "—"} health="good" icon={CalendarCheck} />
        <KpiCard label="Delayed Activities" value={formatNumber(k.delayedActivities)} detail="Forecast finish after baseline" health={k.delayedActivities > 0 ? "warning" : "good"} icon={TriangleAlert} />
        <KpiCard label="Critical Activities" value={formatNumber(k.criticalActivities)} detail={`TF ≤ ${data.criticalThresholdDays} d or P6 critical`} health={k.criticalActivities > 0 ? "critical" : "good"} icon={CircleAlert} />
        <KpiCard label="Total Manpower" value={k.manpower ? formatNumber(k.manpower.actual) : "—"} detail={k.manpower ? `Persons on ${formatDate(k.manpower.date)} (plan ${formatNumber(k.manpower.planned)})` : "No manpower recorded"} icon={Users} />
        <KpiCard label="Open Constraints" value={formatNumber(k.openConstraints)} detail={`Open at ${formatDate(dataDate)}`} health={k.openConstraints > 0 ? "warning" : "good"} icon={Flag} />
      </section>

      <SectionCard
        title="Progress S-Curve"
        description={`Cumulative weighted progress (%) per ${data.granularity === "WEEK" ? "week" : "month"} · Baseline = planned from baseline dates · Current Planned = current schedule dates · Actual = recorded progress · Forecast = remaining work to forecast finish.`}
      >
        {data.sCurve.length > 1 ? (
          <ProgressSCurveChart points={data.sCurve} dataDate={dataDate} fileName={`${file}_s-curve`} />
        ) : (
          <NoData message={data.progressMessage ? "The S-curve needs an approved weighting configuration." : "No weighted activities in this selection."} />
        )}
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Discipline Progress" description="Planned vs actual cumulative progress (%) at the data date, weighted.">
          {data.disciplines.some((d) => d.hasActivities) ? (
            <PlannedActualChart
              items={data.disciplines.map((d) => ({ label: d.hasActivities ? d.label : `${d.label} (no activities)`, planned: d.plannedPct, actual: d.actualPct }))}
              fileName={`${file}_disciplines`}
              ariaLabel="Planned versus actual progress by discipline"
            />
          ) : (
            <NoData message={data.progressMessage ? "Needs an approved weighting configuration." : "No discipline is assigned to the activities in this selection."} />
          )}
        </SectionCard>
        <SectionCard title="Area Progress" description="Planned vs actual cumulative progress (%) by unit, zone, module, system and subsystem.">
          <AreaProgressTabs
            fileName={`${file}_areas`}
            levels={AREA_LEVELS.filter((l) => l.level !== "AREA" || data.areas.AREA.length > 0).map((l) => ({
              level: l.level,
              label: l.label,
              items: data.areas[l.level].map((g) => ({ label: g.label, planned: g.plannedPct, actual: g.actualPct })),
            }))}
          />
        </SectionCard>
      </div>

      <SectionCard
        title="Manpower Histogram"
        description={`${data.granularity === "WEEK" ? "Headcount per week (persons)" : "Average headcount per month (persons)"} · Actual up to the data date, forecast from the current schedule after it, planned from the baseline.`}
      >
        {!data.manpower.hasData ? (
          <NoData message="No manpower has been recorded for this project." />
        ) : data.manpower.points.length === 0 ? (
          <NoData message={data.filter.areaId && !data.manpower.recordedByArea ? "Manpower of this project is not recorded by area." : "No manpower records match the filters / date range."} />
        ) : (
          <ManpowerForecastChart points={data.manpower.points} dataDate={dataDate} monthly={data.granularity === "MONTH"} fileName={`${file}_manpower`} />
        )}
      </SectionCard>

      <SectionCard title="Milestone Dashboard" description="Variance = actual (or forecast) date − baseline date, calendar days (+ = late). Milestones are not filtered by discipline / area / contractor.">
        {data.milestones.length === 0 ? (
          <NoData message="No milestones are defined for this project." />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Milestone</TableHead>
                  <TableHead>Baseline Date</TableHead>
                  <TableHead>Current Date</TableHead>
                  <TableHead>Forecast Date</TableHead>
                  <TableHead>Actual Date</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.milestones.map((m) => (
                  <TableRow key={m.code}>
                    <TableCell>
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{m.code}</span>
                      {m.name}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(m.baselineDate)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(m.currentDate)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(m.forecastDate)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(m.actualDate)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", (m.varianceDays ?? 0) > 0 && "font-semibold text-critical")}>{signedDays(m.varianceDays)}</TableCell>
                    <TableCell>
                      <Badge className={MILESTONE_STYLE[m.status]}>{m.statusLabel}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
