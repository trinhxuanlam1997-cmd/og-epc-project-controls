/** Construction dashboard (rendering only). */
import type { ReactNode } from "react";
import { Gauge, HardHat, ListChecks, ShieldAlert, Users, Wrench } from "lucide-react";
import { EarnedProgressChart, ProductivityTrendChart, ReadinessByConditionChart } from "@/components/charts/construction-charts";
import { ManpowerForecastChart } from "@/components/charts/manpower-forecast-chart";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WORKFRONT_CONDITIONS } from "@/lib/domain/construction/registers";
import { formatDate, formatNumber } from "@/lib/format";
import type { ConstructionData } from "@/lib/services/construction/construction-service";
import { cn } from "@/lib/utils";

export const RECOVERY_STYLE: Record<string, string> = {
  PROPOSED: "bg-warning/15 text-warning",
  APPROVED: "bg-primary/10 text-primary",
  IN_PROGRESS: "bg-primary text-primary-foreground",
  COMPLETED: "bg-success text-white",
  CANCELLED: "bg-muted text-muted-foreground",
};
export const CRITICALITY_STYLE: Record<string, string> = {
  CRITICAL: "bg-critical text-white",
  NEAR_CRITICAL: "bg-warning text-white",
  NON_CRITICAL: "bg-success/15 text-success",
  UNKNOWN: "bg-muted text-muted-foreground",
};

export function SmallTable({ headers, rows, empty = "None." }: { headers: string[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="py-3 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="max-h-[420px] overflow-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow>
            {headers.map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}>
              {r.map((c, j) => (
                <TableCell key={j} className="text-xs whitespace-normal">
                  {c}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ConstructionDashboard({ data }: { data: ConstructionData }) {
  const file = `${data.project.code}_${data.project.dataDate ?? ""}`;
  const planned = data.disciplineProgress.reduce((s, d) => s + d.plannedManhours, 0);
  const earned = data.disciplineProgress.reduce((s, d) => s + d.earnedManhours, 0);
  const lastPf = [...data.trend].reverse().find((t) => t.productivityFactor !== null);
  const recentPf = data.trend.slice(-4).filter((t) => t.actualManhours > 0);
  const pf4 = recentPf.length ? recentPf.reduce((s, t) => s + t.earnedManhours, 0) / recentPf.reduce((s, t) => s + t.actualManhours, 0) : null;
  const ready = data.workfront.filter((w) => w.readiness.status === "READY").length;
  const openConstraints = data.constraints.filter((c) => c.timing.open);
  const activeRecovery = data.recovery.filter((r) => r.status === "APPROVED" || r.status === "IN_PROGRESS");
  const m = data.manpower.totals;

  const readinessRows = WORKFRONT_CONDITIONS.map((c) => {
    const row = { label: c.label, ready: 0, notReady: 0, notApplicable: 0, notAssessed: 0 };
    for (const w of data.workfront) {
      const s = w.checks[c.key]?.status;
      if (s === "READY") row.ready++;
      else if (s === "NOT_READY") row.notReady++;
      else if (s === "NOT_APPLICABLE") row.notApplicable++;
      else row.notAssessed++;
    }
    return row;
  });
  const critLevels = ["CRITICAL", "NEAR_CRITICAL", "NON_CRITICAL", "UNKNOWN"] as const;

  return (
    <div className="space-y-4">
      <section aria-label="Construction KPIs" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Construction Progress" value={planned > 0 ? `${((earned / planned) * 100).toFixed(1)}%` : "—"} detail="Earned ÷ planned manhours (quantities)" icon={HardHat} />
        <KpiCard label="Productivity Factor" value={pf4 === null ? "—" : pf4.toFixed(2)} detail={lastPf ? `Last 4 periods · latest ${formatDate(lastPf.date)}` : "No manhours recorded"} health={pf4 === null ? "neutral" : pf4 >= 1 ? "good" : pf4 >= 0.9 ? "warning" : "critical"} icon={Gauge} />
        <KpiCard label="Manpower" value={m ? formatNumber(m.actual) : "—"} detail={m ? `Plan ${formatNumber(m.planned)} · ${formatDate(data.manpower.latestDate)}` : "No manpower recorded"} icon={Users} />
        <KpiCard label="Manpower Shortage" value={m ? formatNumber(m.shortage) : "—"} detail={m ? `Overtime ${formatNumber(m.overtimeHours)} h` : "—"} health={m && m.shortage > 0 ? "warning" : "good"} icon={Users} />
        <KpiCard label="Workfront Ready" value={data.workfront.length ? `${ready} / ${data.workfront.length}` : "—"} detail="Unfinished construction activities" health={data.workfront.length && ready < data.workfront.length ? "warning" : "good"} icon={ListChecks} />
        <KpiCard label="Open Constraints" value={String(openConstraints.length)} detail={`${openConstraints.filter((c) => c.scheduleCriticality === "CRITICAL").length} on critical activities · ${openConstraints.filter((c) => c.timing.overdue).length} overdue`} health={openConstraints.some((c) => c.scheduleCriticality === "CRITICAL") ? "critical" : openConstraints.length ? "warning" : "good"} icon={ShieldAlert} />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Construction Progress by Discipline" description="Quantity-based: installed quantity × norm ÷ planned quantity × norm (earned manhours %).">
          {data.disciplineProgress.length ? <EarnedProgressChart items={data.disciplineProgress} fileName={`${file}_construction_progress`} /> : <NoData message="No construction discipline is defined. Add the standard construction disciplines in Quantities & Productivity." />}
        </SectionCard>
        <SectionCard title="Productivity Trend" description="Productivity factor per period = earned manhours ÷ actual manhours (> 1 = better than norm).">
          {data.trend.length > 1 ? <ProductivityTrendChart points={data.trend} fileName={`${file}_productivity`} /> : <NoData message="No quantity records with manhours yet." />}
        </SectionCard>
      </div>

      <SectionCard title="Manpower Histogram" description="Headcount per week (persons): actual up to the data date, forecast after it, planned line.">
        {data.manpower.histogram.length > 0 && data.project.dataDate ? (
          <ManpowerForecastChart points={data.manpower.histogram} dataDate={data.project.dataDate} monthly={false} fileName={`${file}_manpower`} />
        ) : (
          <NoData message="No manpower recorded. Enter manpower in Manpower Management." />
        )}
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Workfront Readiness" description="Unfinished construction activities per condition. Not assessed conditions are never counted as ready.">
          {data.workfront.length ? <ReadinessByConditionChart rows={readinessRows} fileName={`${file}_workfront`} /> : <NoData message="No unfinished construction activity." />}
        </SectionCard>
        <SectionCard title="Open Constraint Summary" description="Schedule criticality from the total float (website CPM) of the impacted activities.">
          <SmallTable
            headers={["Schedule criticality", "Open", "In progress", "Overdue", "Target after need"]}
            rows={critLevels.map((level) => {
              const list = openConstraints.filter((c) => c.scheduleCriticality === level);
              return [
                <Badge key="b" className={CRITICALITY_STYLE[level]}>{level.replace("_", " ")}</Badge>,
                list.filter((c) => c.status === "OPEN").length,
                list.filter((c) => c.status === "IN_PROGRESS").length,
                <span key="o" className={cn(list.some((c) => c.timing.overdue) && "font-semibold text-critical")}>{list.filter((c) => c.timing.overdue).length}</span>,
                list.filter((c) => c.timing.targetLate).length,
              ];
            })}
          />
        </SectionCard>
      </div>

      <SectionCard title="Recovery Plan Tracking" description="Gap = current forecast finish (website CPM) − revised finish (+ = still behind the recovery target).">
        <SmallTable
          headers={["ID", "Activity / WBS", "Action", "Original", "Revised", "Forecast", "Gap (d)", "Status", "On track"]}
          rows={data.recovery.map((r) => [
            r.code,
            r.activity ? `${r.activity.activityId}` : (r.wbs?.code ?? "—"),
            r.action,
            formatDate(r.originalFinish),
            formatDate(r.revisedFinish),
            formatDate(r.currentForecastFinish),
            r.tracking.gapToRevisedDays === null ? "—" : <span key="g" className={cn(r.tracking.gapToRevisedDays > 0 ? "font-semibold text-critical" : "text-success")}>{r.tracking.gapToRevisedDays > 0 ? "+" : ""}{r.tracking.gapToRevisedDays}</span>,
            <Badge key="s" className={RECOVERY_STYLE[r.status]}>{r.status.replace("_", " ")}</Badge>,
            r.tracking.onTrack === null ? "—" : r.tracking.onTrack ? "Yes" : <span key="n" className="font-semibold text-critical">No{r.tracking.overdue ? " · overdue" : ""}</span>,
          ])}
          empty={`No recovery action. ${activeRecovery.length === 0 ? "Create recovery actions in Recovery Plan." : ""}`}
        />
      </SectionCard>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Wrench className="size-3" /> Weighted overall progress by the approved weighting configuration is shown on the Executive Summary; this page measures installed quantities.
      </p>
    </div>
  );
}
