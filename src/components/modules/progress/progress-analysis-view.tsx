/** Renders the engine result (no calculation here — values come from the progress service). */
import { Activity, CalendarClock, Gauge, Target, TrendingUp, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { SCurveChart } from "@/components/charts/s-curve-chart";
import { KpiCard } from "@/components/shared/kpi-card";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PeriodComparison, PhaseProgress } from "@/lib/domain/progress-engine/engine";
import type { GroupProgress, PpiStatus } from "@/lib/domain/progress-engine/rollup";
import { ppiHealth, scheduleVarianceHealth, type Health } from "@/lib/domain/kpis";
import { formatDate, formatIndex, formatPercent, formatSignedPercent } from "@/lib/format";
import type { ProgressPageData } from "@/lib/services/progress/progress-service";
import { cn } from "@/lib/utils";
import { Notice } from "../data-import/controls";
import { describeConfig } from "./config-labels";
import { FindingsTable } from "./finding-list";
import { SaveSnapshotButton } from "./save-snapshot-button";

const PPI_NOTE: Record<PpiStatus, string> = {
  CALCULATED: "Actual ÷ Planned",
  NOTHING_PLANNED: "Planned = 0: PPI not defined",
  PROGRESS_BEFORE_PLAN: "Progress before plan (Planned = 0)",
  NOT_AVAILABLE: "Not available",
};

const signedDays = (d: number | null) => (d === null ? "—" : `${d > 0 ? "+" : ""}${d} d`);
const svText = (v: number | null) => (v === null ? "—" : formatSignedPercent(v, 2));
const dayHealth = (d: number | null): Health => (d === null ? "neutral" : d > 0 ? "critical" : "good");
const toneClass: Record<Health, string> = { good: "text-success", warning: "text-warning", critical: "text-critical", neutral: "" };

function GroupTable({ rows, showTime }: { rows: Array<GroupProgress | PhaseProgress>; showTime?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Group</TableHead>
            <TableHead className="text-right">Weight</TableHead>
            <TableHead className="text-right">Activities</TableHead>
            <TableHead className="text-right">Planned</TableHead>
            <TableHead className="text-right">Actual</TableHead>
            <TableHead className="text-right">SV</TableHead>
            <TableHead className="text-right">PPI</TableHead>
            {showTime && (
              <>
                <TableHead>BL Finish</TableHead>
                <TableHead>Forecast Finish</TableHead>
                <TableHead className="text-right">Finish Var.</TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((g) => {
            const time = "time" in g ? g.time : null;
            return (
              <TableRow key={g.key}>
                <TableCell className="font-medium whitespace-nowrap">{g.label}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPercent(g.weight * 100, 2)}</TableCell>
                <TableCell className="text-right tabular-nums">{g.activityCount}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPercent(g.plannedPct, 2)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPercent(g.actualPct, 2)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", g.scheduleVariance !== null && toneClass[scheduleVarianceHealth(g.scheduleVariance)])}>{svText(g.scheduleVariance)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", toneClass[ppiHealth(g.ppi)])} title={PPI_NOTE[g.ppiStatus]}>
                  {g.ppi === null ? (g.ppiStatus === "NOT_AVAILABLE" ? "—" : "n/a") : formatIndex(g.ppi)}
                </TableCell>
                {showTime && (
                  <>
                    <TableCell className="whitespace-nowrap">{formatDate(time?.baselineFinish)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(time?.forecastFinish)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", toneClass[dayHealth(time?.finishVarianceDays ?? null)])}>{signedDays(time?.finishVarianceDays ?? null)}</TableCell>
                  </>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function ComparisonCard({ title, c, empty }: { title: string; c: PeriodComparison | null; empty: string }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <div className="text-xs font-semibold text-primary uppercase">{title}</div>
      {!c ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Period</dt>
          <dd className="text-right">
            {formatDate(c.from.date)} → {formatDate(c.to.date)}
          </dd>
          <dt className="text-muted-foreground">Actual</dt>
          <dd className="text-right tabular-nums">
            {formatPercent(c.from.actualPct, 2)} → {formatPercent(c.to.actualPct, 2)}
          </dd>
          <dt className="text-muted-foreground">Planned</dt>
          <dd className="text-right tabular-nums">
            {formatPercent(c.from.plannedPct, 2)} → {formatPercent(c.to.plannedPct, 2)}
          </dd>
          <dt className="text-muted-foreground">Actual gain</dt>
          <dd className="text-right font-medium tabular-nums">{svText(c.actualGain)}</dd>
          <dt className="text-muted-foreground">Planned gain</dt>
          <dd className="text-right tabular-nums">{svText(c.plannedGain)}</dd>
          <dt className="text-muted-foreground">Period variance</dt>
          <dd className={cn("text-right font-semibold tabular-nums", c.periodVariance !== null && (c.periodVariance < 0 ? "text-critical" : "text-success"))}>{svText(c.periodVariance)}</dd>
        </dl>
      )}
    </div>
  );
}

function Collapsible({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border bg-card p-4 shadow-xs">
      <summary className="cursor-pointer text-sm font-semibold text-primary select-none">{title}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

export function ProgressAnalysisView({ data }: { data: ProgressPageData }) {
  const { result, project, dataDate } = data;
  if (!dataDate) return <Notice tone="warning">The project has no data date yet. Import a schedule first (Data Import).</Notice>;
  if (!result) return null;
  if (!result.ok) {
    return (
      <div className="space-y-3">
        <Notice tone="error">
          <span className="font-semibold">Progress not calculated.</span> {result.message}
        </Notice>
        {result.reason === "NO_APPROVED_CONFIG" && (
          <Notice tone="info">Open “Weighting Configuration”, create a configuration (weighting method and, where needed, weights), and have it approved by a Project Admin or Planning Manager.</Notice>
        )}
        {result.findings.length > 0 && (
          <SectionCard title="Weighting findings" description="Fix these in a new configuration version.">
            <FindingsTable findings={result.findings} />
          </SectionCard>
        )}
      </div>
    );
  }

  const o = result.overall;
  const t = o.time;
  const delayedActs = result.activities.filter((a) => a.isDelayed && a.status !== "COMPLETED");
  const points = result.history
    .filter((h) => h.plannedPct !== null)
    .map((h) => ({ date: h.date, planned: h.plannedPct!, actual: h.actualPct, forecast: null }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-3 text-xs shadow-xs">
        <div className="space-y-0.5">
          <div>
            <span className="font-semibold text-primary">Weighting v{result.config.version} – {result.config.name}</span> (approved {result.config.approvedAt?.slice(0, 10) ?? "—"})
          </div>
          <div className="text-muted-foreground">{describeConfig(result.config)}</div>
          <div className="text-muted-foreground">
            {result.isLatestDataDate ? "Latest data date: current schedule values." : "Earlier data date: progress recorded at that date (history)."} Active baseline: {project.activeBaseline?.name ?? "none"}.
          </div>
        </div>
        <div className="space-y-2 text-right">
          {data.savedSnapshot ? (
            <div className="text-muted-foreground">
              Saved for this date: actual {formatPercent(data.savedSnapshot.actualPct, 2)} · planned {formatPercent(data.savedSnapshot.plannedPct, 2)}
              {data.savedSnapshot.weightingVersion ? ` (weighting v${data.savedSnapshot.weightingVersion})` : " (imported / sample)"}
              {data.savedSnapshot.calculatedAt ? ` · ${data.savedSnapshot.calculatedAt.slice(0, 16).replace("T", " ")} UTC` : ""}
            </div>
          ) : (
            <div className="text-warning">Not saved yet for this data date.</div>
          )}
          {project.canEdit && <SaveSnapshotButton projectId={project.id} dataDate={dataDate} disabled={o.plannedPct === null} />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Planned Progress" value={formatPercent(o.plannedPct, 2)} detail={`Baseline at ${formatDate(dataDate)}`} icon={Target} />
        <KpiCard label="Actual Progress" value={formatPercent(o.actualPct, 2)} detail={`${result.config.actualProgressBasis === "PHYSICAL" ? "Physical" : "Duration"} % weighted`} icon={TrendingUp} />
        <KpiCard
          label="Schedule Variance"
          value={svText(o.scheduleVariance)}
          detail="Actual − Planned"
          health={o.scheduleVariance === null ? "neutral" : scheduleVarianceHealth(o.scheduleVariance)}
          icon={Activity}
        />
        <KpiCard label="Progress Perf. Index" value={o.ppi === null ? "n/a" : formatIndex(o.ppi)} detail={PPI_NOTE[o.ppiStatus]} health={ppiHealth(o.ppi)} icon={Gauge} />
        <KpiCard
          label="Forecast Completion"
          value={formatDate(t.forecastFinish)}
          detail={`${signedDays(t.finishVarianceDays)} vs baseline ${formatDate(t.baselineFinish)}`}
          health={dayHealth(t.finishVarianceDays)}
          icon={CalendarClock}
        />
        <KpiCard
          label="Delayed Activities"
          value={String(delayedActs.length)}
          detail={`${result.counts.behindPlan} behind plan · ${result.counts.completed}/${result.counts.activities} completed`}
          health={delayedActs.length > 0 ? "warning" : "good"}
          icon={TriangleAlert}
        />
      </div>

      <SectionCard title="Progress by Phase" description="Overall = Σ(weight × %) ÷ Σ weight. Phases without weighted activities show no progress.">
        <GroupTable rows={[{ ...o, label: "Overall Project" }, ...result.phases]} showTime />
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Time Analysis" description="Calendar days. Forecast finish = remaining duration counted in working days from the data date (data date = first day of remaining work), actual finish when completed. P6 may differ by a day depending on its data date time.">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Baseline start → finish</dt>
            <dd className="text-right">
              {formatDate(t.baselineStart)} → {formatDate(t.baselineFinish)}
            </dd>
            <dt className="text-muted-foreground">Baseline Duration</dt>
            <dd className="text-right tabular-nums">{t.baselineDurationDays ?? "—"} d</dd>
            <dt className="text-muted-foreground">Current start → forecast finish</dt>
            <dd className="text-right">
              {formatDate(t.currentStart)} → {formatDate(t.forecastFinish)}
            </dd>
            <dt className="text-muted-foreground">Current Duration</dt>
            <dd className="text-right tabular-nums">{t.currentDurationDays ?? "—"} d</dd>
            <dt className="text-muted-foreground">Remaining Duration</dt>
            <dd className="text-right tabular-nums">{t.remainingDurationDays ?? "—"} d</dd>
            <dt className="text-muted-foreground">Schedule Variance (finish)</dt>
            <dd className={cn("text-right font-semibold tabular-nums", toneClass[dayHealth(t.finishVarianceDays)])}>{signedDays(t.finishVarianceDays)}</dd>
            <dt className="text-muted-foreground">Forecast Completion Date</dt>
            <dd className="text-right font-semibold">{formatDate(t.forecastFinish)}</dd>
          </dl>
          {t.missingForecast > 0 && <p className="mt-2 text-xs text-warning">{t.missingForecast} activity(ies) without a forecast (no remaining duration): forecast completion is not available.</p>}
        </SectionCard>
        <SectionCard title="Historical Comparison" description="From progress recorded at each data date.">
          <div className="grid gap-3 sm:grid-cols-2">
            <ComparisonCard title="Current week vs previous week" c={result.comparisons.previousWeek} empty="No data date one week earlier." />
            <ComparisonCard title="Current month vs previous month" c={result.comparisons.previousMonth} empty="No data date in the previous month." />
          </div>
          <div className="mt-3 rounded-lg border bg-background p-3 text-sm">
            <div className="text-xs font-semibold text-primary uppercase">Current period vs baseline</div>
            <div className="mt-1">
              Actual {formatPercent(result.comparisons.baseline.actualPct, 2)} vs planned {formatPercent(result.comparisons.baseline.plannedPct, 2)} → SV{" "}
              <span className="font-semibold">{svText(result.comparisons.baseline.scheduleVariance)}</span>, PPI {result.comparisons.baseline.ppi === null ? "n/a" : formatIndex(result.comparisons.baseline.ppi)}
            </div>
          </div>
        </SectionCard>
      </div>

      {points.length > 1 && (
        <SectionCard title="Progress History (S-curve)" description="Planned vs actual at every data date up to the selected one.">
          <SCurveChart points={points} reportingDate={dataDate} />
        </SectionCard>
      )}

      <Collapsible title={`Progress by WBS (${result.breakdowns.wbs.length})`}>
        <GroupTable rows={result.breakdowns.wbs} />
      </Collapsible>
      <Collapsible title={`Progress by Discipline (${result.breakdowns.discipline.length})`}>
        <GroupTable rows={result.breakdowns.discipline} />
      </Collapsible>
      <Collapsible title={`Progress by Area (${result.breakdowns.area.length})`}>
        <GroupTable rows={result.breakdowns.area} />
      </Collapsible>
      <Collapsible title={`Progress by System (${result.breakdowns.system.length})`}>
        <GroupTable rows={result.breakdowns.system} />
      </Collapsible>

      <Collapsible title={`Activity Progress (${result.activities.length})`} open>
        <div className="max-h-[560px] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow>
                <TableHead>Activity ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Weight</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Physical</TableHead>
                <TableHead className="text-right">Duration</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Var.</TableHead>
                <TableHead className="text-right">Rem. Dur.</TableHead>
                <TableHead>BL Finish</TableHead>
                <TableHead>Forecast Finish</TableHead>
                <TableHead title="Current finish from the imported P6 schedule">P6 Finish</TableHead>
                <TableHead className="text-right">Finish Var.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.activities.map((a) => (
                <TableRow key={a.activityUuid}>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{a.activityId}</TableCell>
                  <TableCell className="max-w-64 truncate" title={a.name}>
                    {a.name}
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{a.status.replace("_", " ")}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.weightPct > 0 ? formatPercent(a.weightPct, 3) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(a.plannedPct, 1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(a.physicalPct, 1)}</TableCell>
                  <TableCell className="text-right tabular-nums" title={a.durationPctSource === "CALCULATED" ? "Calculated from durations" : "Reported"}>
                    {formatPercent(a.durationPct, 1)}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatPercent(a.actualPct, 1)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", a.variancePct !== null && a.variancePct < 0 && "text-critical")}>{a.variancePct === null ? "—" : formatSignedPercent(a.variancePct, 1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.remainingDuration ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(a.plannedFinish)}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(a.forecastFinish)}</TableCell>
                  <TableCell className={cn("whitespace-nowrap", a.currentFinish !== a.forecastFinish && "text-muted-foreground")}>{formatDate(a.currentFinish)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", a.isDelayed && "font-semibold text-critical")}>{signedDays(a.finishVarianceDays)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Collapsible>

      <Collapsible title={`Data findings (${result.findings.length})`}>
        <FindingsTable findings={result.findings} />
      </Collapsible>
    </div>
  );
}
