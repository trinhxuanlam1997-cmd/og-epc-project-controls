/** Server-rendered views of the schedule analysis (no calculation here). */
import type { ReactNode } from "react";
import { CircleAlert, GitBranch, ListChecks, ShieldAlert, Timer, TriangleAlert } from "lucide-react";
import { KpiCard } from "@/components/shared/kpi-card";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RECONCILED_FIELDS } from "@/lib/domain/cpm/schedule-review";
import { formatDate } from "@/lib/format";
import type { ScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { cn } from "@/lib/utils";
import { Notice } from "../data-import/controls";

const show = (v: string | number | null) => (v === null ? "—" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : String(v));
const signed = (n: number | null | undefined, unit = "") => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${n}${unit}`);
const tone = (n: number | null | undefined) => (n === null || n === undefined ? "" : n > 0 ? "text-critical font-semibold" : n < 0 ? "text-success" : "");

function SimpleTable({ headers, rows, empty = "None." }: { headers: string[]; rows: Array<Array<ReactNode>>; empty?: string }) {
  if (rows.length === 0) return <p className="py-3 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="max-h-[480px] overflow-auto rounded-md border">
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

export function EquivalenceNotice({ a }: { a: ScheduleAnalysis }) {
  const matched = a.reconciliation?.allMatched === true && a.logic.networkValid;
  return (
    <Notice tone={matched ? "success" : "warning"}>
      <span className="font-semibold">{matched ? "Matches the imported P6 values." : "Not verified as equivalent to Primavera P6."}</span> {a.equivalence.statement}
      {a.equivalence.unsupported.length > 0 && (
        <span className="mt-1 block text-xs">Not reproduced like P6: {a.equivalence.unsupported.join(" · ")}.</span>
      )}
    </Notice>
  );
}

export function OverviewView({ a }: { a: ScheduleAnalysis }) {
  const s = a.summary;
  const logicOpen = Object.values(a.logic.counts).reduce((x, y) => x + y, 0);
  const rec = a.reconciliation;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="Critical (website)" value={String(s.websiteCritical)} detail={a.settings.criticalDefinition === "TOTAL_FLOAT" ? `TF ≤ ${a.settings.criticalThresholdDays} d` : "Longest path"} health={s.websiteCritical ? "critical" : "good"} icon={CircleAlert} />
        <KpiCard label="Near Critical" value={String(s.nearCritical)} detail={`TF ≤ ${a.settings.nearCriticalThresholdDays} d`} health={s.nearCritical ? "warning" : "good"} icon={TriangleAlert} />
        <KpiCard label="Negative Float" value={String(s.negativeFloat)} detail={`P6: ${s.p6NegativeFloat}`} health={s.negativeFloat ? "critical" : "good"} icon={ShieldAlert} />
        <KpiCard label="Delayed vs Baseline" value={String(s.delayed)} detail="Forecast finish after BL finish" health={s.delayed ? "warning" : "good"} icon={Timer} />
        <KpiCard label="P6 Critical Flag" value={String(s.p6Critical)} detail={`${s.criticalFlagDifferences} differ from website flag`} icon={GitBranch} />
        <KpiCard label="Logic Issues (open)" value={String(logicOpen)} detail={`${a.logic.exceptionsApplied} approved exception(s)`} health={a.logic.networkValid ? (logicOpen ? "warning" : "good") : "critical"} icon={ListChecks} />
        <KpiCard label="Project Early Finish" value={formatDate(a.projectEarlyFinish)} detail={`Website CPM · data date ${formatDate(a.dataDate)}`} />
        <KpiCard label="Backward Pass From" value={formatDate(a.projectLateFinish)} detail={a.settings.mustFinishBy ? "Must finish by" : "Project early finish"} />
      </div>
      <EquivalenceNotice a={a} />
      {a.cpmMessage && <Notice tone="error">{a.cpmMessage}</Notice>}
      {a.cycles.length > 0 && <Notice tone="error">Loops: {a.cycles.map((c) => c.join(" → ")).join(" | ")}</Notice>}
      {rec && (
        <SectionCard title="Reconciliation with the imported P6 values" description="Unfinished activities. For in-progress activities the P6 start columns may hold the actual or the remaining start: both are accepted. Floats compared in whole working days.">
          <div className="grid gap-4 xl:grid-cols-2">
            <SimpleTable
              headers={["Field", "Compared", "Matched", "Match %"]}
              rows={RECONCILED_FIELDS.map((f) => {
                const v = rec.perField[f.key];
                return [f.label, v.compared, v.matched, v.compared ? `${Math.round((v.matched / v.compared) * 100)} %` : "—"];
              })}
            />
            <SimpleTable
              headers={["Activity", "Field", "P6", "Website"]}
              rows={rec.differences.slice(0, 300).map((d) => [d.activityId, RECONCILED_FIELDS.find((f) => f.key === d.field)!.label, show(d.p6), show(d.website)])}
              empty="No difference."
            />
          </div>
        </SectionCard>
      )}
      <SectionCard title="P6 flag vs website flag" description="The P6 critical flag and total float are kept as imported; the website flag comes from the website CPM with the project settings.">
        <SimpleTable
          headers={["Activity", "Name", "P6 TF", "P6 Critical", "Web TF", "Web Critical", "Near Critical", "Longest Path"]}
          rows={a.rows
            .filter((r) => r.website && (r.website.critical !== r.p6.critical || r.website.totalFloat !== r.p6.totalFloat))
            .slice(0, 300)
            .map((r) => [r.activityId, r.name, r.p6.totalFloat ?? "—", r.p6.critical ? "Yes" : "No", r.website!.totalFloat ?? "—", r.website!.critical ? "Yes" : "No", r.website!.nearCritical ? "Yes" : "", r.website!.onLongestPath ? "Yes" : ""])}
          empty="P6 and website agree on float and critical flag for all unfinished activities."
        />
      </SectionCard>
      {a.warnings.length > 0 && (
        <SectionCard title={`Calculation warnings (${a.warnings.length})`}>
          <SimpleTable headers={["Activity", "Warning"]} rows={a.warnings.slice(0, 200).map((w) => [w.activityId ?? "—", w.message])} />
        </SectionCard>
      )}
    </div>
  );
}

export function BaselineView({ a }: { a: ScheduleAnalysis }) {
  const milestones = a.variance.filter((v) => v.isMilestone);
  return (
    <div className="space-y-4">
      <SectionCard title="Milestone variance" description="Working days of the activity calendar (+ = later than baseline).">
        <SimpleTable
          headers={["Milestone", "Name", "BL Date", "Current / Actual", "Variance (wd)", "BL TF", "Current TF (P6)", "TF Variation"]}
          rows={milestones.map((v) => [v.activityId, v.name, formatDate(v.baselineFinish), formatDate(v.currentFinish), <span key="f" className={tone(v.finishVariance)}>{signed(v.finishVariance)}</span>, v.baselineTotalFloat ?? "—", v.currentTotalFloat ?? "—", signed(v.floatVariation)])}
          empty="No milestone activities."
        />
      </SectionCard>
      <SectionCard title="Activities – baseline vs current" description={`Baseline = BL Start / BL Finish of the activities${a.project.activeBaseline ? `; baseline total float from “${a.project.activeBaseline}”` : ""}. Current = actual dates once started, otherwise current schedule dates.`}>
        <SimpleTable
          headers={["Activity", "Name", "BL Start", "Cur. Start", "Start Var.", "BL Finish", "Cur. Finish", "Finish Var.", "BL Dur.", "Cur. Dur.", "Dur. Var.", "TF Var."]}
          rows={a.variance
            .filter((v) => !v.isMilestone)
            .map((v) => [
              v.activityId,
              v.name,
              formatDate(v.baselineStart),
              formatDate(v.currentStart),
              <span key="s" className={tone(v.startVariance)}>{signed(v.startVariance)}</span>,
              formatDate(v.baselineFinish),
              formatDate(v.currentFinish),
              <span key="f" className={tone(v.finishVariance)}>{signed(v.finishVariance)}</span>,
              v.baselineDuration ?? "—",
              v.currentDuration ?? "—",
              <span key="d" className={tone(v.durationVariance)}>{signed(v.durationVariance)}</span>,
              signed(v.floatVariation),
            ])}
        />
      </SectionCard>
    </div>
  );
}

export function DelayView({ a }: { a: ScheduleAnalysis }) {
  const d = a.delays;
  if (!d) return <Notice tone="warning">{a.cpmMessage ?? "Delay analysis needs the website CPM."}</Notice>;
  return (
    <div className="space-y-4">
      <Notice tone="info">
        Total float shows where time is short; it does not by itself explain why. Driving paths and candidates below are inputs for the delay review with the responsible parties, not conclusions.
      </Notice>
      <SectionCard title={`Delayed activities (${d.delayed.length})`} description="Website forecast finish after baseline finish (working days), with the driving path from the data date.">
        <SimpleTable
          headers={["Activity", "Name", "BL Finish", "Forecast Finish", "Delay (wd)", "Total Float", "Driving path"]}
          rows={d.delayed.slice(0, 200).map((x) => [x.activityId, x.name, formatDate(x.baselineFinish), formatDate(x.forecastFinish), <span key="d" className="font-semibold text-critical">+{x.delayDays}</span>, x.totalFloat ?? "—", x.drivingPath.join(" → ")])}
        />
      </SectionCard>
      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title={`Negative float (${d.negativeFloat.length})`}>
          <SimpleTable headers={["Activity", "Name", "Total Float"]} rows={d.negativeFloat.map((x) => [x.activityId, x.name, <span key="t" className="font-semibold text-critical">{x.totalFloat}</span>])} />
        </SectionCard>
        <SectionCard title={`Critical milestones (${d.criticalMilestones.length})`}>
          <SimpleTable headers={["Milestone", "Name", "BL", "Forecast", "Delay (wd)", "TF"]} rows={d.criticalMilestones.map((x) => [x.activityId, x.name, formatDate(x.baselineFinish), formatDate(x.forecastFinish), signed(x.delayDays), x.totalFloat ?? "—"])} />
        </SectionCard>
      </div>
      <SectionCard title={`Main schedule drivers – longest path (${d.drivers.length})`} description="Unfinished activities whose driving relationships lead to the project early finish.">
        <SimpleTable headers={["#", "Activity", "Name", "Early Start", "Early Finish", "Total Float"]} rows={d.drivers.map((x, i) => [i + 1, x.activityId, x.name, formatDate(x.earlyStart), formatDate(x.earlyFinish), x.totalFloat ?? "—"])} />
      </SectionCard>
      <SectionCard title="Potential recovery activities (candidates to review)" description="Critical / near-critical work with the most remaining duration — where crashing, fast-tracking or re-sequencing could be examined.">
        <SimpleTable
          headers={["Activity", "Name", "Remaining (d)", "Total Float", "Longest path"]}
          rows={d.recoveryCandidates.map((x) => [x.activityId, x.name, x.remainingDuration, x.totalFloat ?? "—", <span key="l" className={cn(x.onLongestPath && "font-semibold text-critical")}>{x.onLongestPath ? "Yes" : ""}</span>])}
        />
      </SectionCard>
    </div>
  );
}
