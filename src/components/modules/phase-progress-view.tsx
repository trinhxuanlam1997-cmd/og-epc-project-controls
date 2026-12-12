import { CheckCircle2, AlertOctagon, Activity, Gauge, Target, TrendingUp } from "lucide-react";
import { ProgressBarChart } from "@/components/charts/progress-bar-chart";
import { SCurveChart } from "@/components/charts/s-curve-chart";
import { KpiCard } from "@/components/shared/kpi-card";
import { SectionCard } from "@/components/shared/section-card";
import { ActivityTable } from "@/components/tables/activity-table";
import { MilestoneTable } from "@/components/tables/milestone-table";
import { countHealth, ppiHealth, scheduleVarianceHealth } from "@/lib/domain/kpis";
import { formatIndex, formatNumber, formatPercent, formatSignedPercent } from "@/lib/format";
import type { PhaseView } from "@/lib/services/analytics-service";
import type { IsoDate } from "@/lib/types/project";
import { ModuleScopeNote } from "./module-scope-note";

/** Progress dashboard for one project phase (Engineering, Procurement, Construction, …). */
export function PhaseProgressView({ view, reportingDate, slug }: { view: PhaseView; reportingDate: IsoDate; slug: string }) {
  const { kpis } = view;
  const showDisciplines = view.disciplineProgress.length > 1;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Planned" value={formatPercent(kpis.plannedProgress)} detail={`${view.label} baseline`} icon={Target} />
        <KpiCard label="Actual" value={formatPercent(kpis.actualProgress)} detail="Cumulative earned" health={scheduleVarianceHealth(kpis.scheduleVariance)} icon={TrendingUp} />
        <KpiCard label="Variance" value={formatSignedPercent(kpis.scheduleVariance)} detail="Actual − Planned" health={scheduleVarianceHealth(kpis.scheduleVariance)} icon={Activity} />
        <KpiCard label="PPI" value={formatIndex(kpis.ppi)} detail="Actual ÷ Planned" health={ppiHealth(kpis.ppi)} icon={Gauge} />
        <KpiCard label="Completed" value={`${formatNumber(kpis.completedActivities)} / ${formatNumber(kpis.totalActivities)}`} detail="Activities" icon={CheckCircle2} />
        <KpiCard label="Critical" value={formatNumber(kpis.criticalActivities)} detail="Total float ≤ 0 d" health={countHealth(kpis.criticalActivities, 3)} icon={AlertOctagon} />
      </div>

      <SectionCard title={`${view.label} S-Curve`} description="Cumulative weighted progress: planned vs actual, forecast after cut-off">
        <SCurveChart points={view.sCurve} reportingDate={reportingDate} />
      </SectionCard>

      <div className={showDisciplines ? "grid gap-4 xl:grid-cols-2" : "grid gap-4"}>
        {showDisciplines && (
          <SectionCard title="Progress by Discipline">
            <ProgressBarChart groups={view.disciplineProgress} ariaLabel={`${view.label} progress by discipline`} />
          </SectionCard>
        )}
        <SectionCard title="Progress by Area">
          <ProgressBarChart groups={view.areaProgress} ariaLabel={`${view.label} progress by area`} />
        </SectionCard>
      </div>

      {view.milestones.length > 0 && (
        <SectionCard title={`${view.label} Milestones`}>
          <MilestoneTable rows={view.milestones} />
        </SectionCard>
      )}

      <SectionCard title={`${view.label} Activities`} description={`${view.activities.length} activities (schedule level)`}>
        <ActivityTable rows={view.activities} />
      </SectionCard>

      <ModuleScopeNote slug={slug} />
    </div>
  );
}
