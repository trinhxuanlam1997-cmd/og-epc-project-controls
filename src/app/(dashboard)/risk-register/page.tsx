import { RiskTrendChart } from "@/components/charts/risk-trend-chart";
import { Notice } from "@/components/modules/data-import/controls";
import type { PageProps } from "@/components/modules/module-page";
import { RiskMatrix } from "@/components/modules/risks/risk-matrix";
import { RatingBadge, RiskRegister } from "@/components/modules/risks/risk-register";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { ACTIVE_RISK_STATUSES } from "@/lib/domain/risks/risk-register";
import { formatDate, formatNumber } from "@/lib/format";
import { getSelection } from "@/lib/services/context-service";
import { getRiskRegister, type RiskRegisterData } from "@/lib/services/risks/risk-service";

export const dynamic = "force-dynamic";

type Load = { kind: "ok"; data: RiskRegisterData; isSample: boolean } | { kind: "empty" } | { kind: "error" };

async function load(params: Awaited<PageProps["searchParams"]>): Promise<Load> {
  try {
    const selection = await getSelection(params);
    if (!selection?.project.dbId) return { kind: "empty" };
    const data = await getRiskRegister(await getDatabase(), await getCurrentUser(), selection.project.dbId, { asOf: selection.reportingDate });
    return { kind: "ok", data, isSample: selection.project.isSample === true };
  } catch (error) {
    console.error(error);
    return { kind: "error" };
  }
}

export default async function RiskRegisterPage({ searchParams }: PageProps) {
  const result = await load(await searchParams);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">Risk Register</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">5×5 probability × impact assessment with dated review history, mitigation actions and schedule link (website CPM).</p>
        </div>
        {result.kind === "ok" && (
          <div className="rounded-lg border-2 border-primary/20 bg-card px-4 py-2 text-right">
            <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Assessment as of</div>
            <div className="text-lg font-semibold text-primary tabular-nums">{formatDate(result.data.asOf)}</div>
            <div className="text-xs text-muted-foreground">
              {result.data.project.code} · Data Date {formatDate(result.data.project.dataDate)}
            </div>
          </div>
        )}
      </div>
      {result.kind === "ok" && result.isSample && <Notice tone="warning">SAMPLE DATA project: risks, reviews and mitigation actions are generated for demonstration.</Notice>}
      {result.kind === "error" && <Notice tone="error">The risk register could not be loaded. See the server log.</Notice>}
      {result.kind === "empty" && <NoData message="No project is available." />}
      {result.kind === "ok" && <RiskContent data={result.data} />}
    </div>
  );
}

function RiskContent({ data }: { data: RiskRegisterData }) {
  const s = data.snapshot;
  const active = s.extreme + s.high + s.medium + s.low;
  const openActions = data.risks.flatMap((r) => r.actions.map((a) => ({ ...a, risk: r })));
  const overdue = openActions.filter((a) => a.timing === "OVERDUE").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const top = data.risks
    .filter((r) => r.atDate && ACTIVE_RISK_STATUSES.includes(r.atDate.status))
    .sort((a, b) => b.atDate!.score - a.atDate!.score || (b.atDate!.scheduleImpactDays ?? 0) - (a.atDate!.scheduleImpactDays ?? 0))
    .slice(0, 5);
  const criticalLinked = data.risks.filter((r) => r.atDate && ACTIVE_RISK_STATUSES.includes(r.atDate.status) && r.scheduleCriticality === "CRITICAL").length;
  const historic = data.project.dataDate !== null && data.asOf !== data.project.dataDate;
  return (
    <div className="space-y-4">
      {historic && <Notice tone="info">Matrix, KPIs and trend show the assessment as of {formatDate(data.asOf)} (review history). The register below shows the current values.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Active Risks" value={String(active)} detail={`${s.occurred} occurred · ${s.closed} closed`} />
        <KpiCard label="Extreme / High" value={`${s.extreme} / ${s.high}`} detail="Score ≥ 20 / 10–16" health={s.extreme ? "critical" : s.high ? "warning" : "good"} />
        <KpiCard label="Risk Exposure" value={String(s.exposure)} detail="Σ score of active risks" />
        <KpiCard label="Expected Delay" value={`${formatNumber(s.expectedDelayDays, 1)} d`} detail="Σ probability % × schedule impact" health={s.expectedDelayDays > 0 ? "warning" : "good"} />
        <KpiCard label="On Critical Path" value={String(criticalLinked)} detail={`Linked activity TF ≤ ${data.thresholds.critical} d`} health={criticalLinked ? "critical" : "good"} />
        <KpiCard label="Overdue Actions" value={String(overdue.length)} detail="Open / in progress past due date" health={overdue.length ? "critical" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <SectionCard title="Risk Matrix (5×5)" description={`Active risks as of ${formatDate(data.asOf)}: probability (rows) × impact (columns).`} className="xl:col-span-2">
          <RiskMatrix cells={data.matrix} />
        </SectionCard>
        <SectionCard title="Risk Trend" description="Active risks by rating at each month end (from the review history) and expected schedule delay." className="xl:col-span-3">
          {data.trend.length ? <RiskTrendChart points={data.trend} className="h-72" /> : <NoData message="No reviewed risk yet." />}
        </SectionCard>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Top 5 Risks" description="Highest score as of the assessment date, then schedule impact.">
          {top.length === 0 ? (
            <NoData message="No active risk." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Risk</TableHead>
                  <TableHead>Rating</TableHead>
                  <TableHead className="text-right">Sched. (d)</TableHead>
                  <TableHead>Activity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {top.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-72 text-xs"><span className="font-mono">{r.code}</span> <span title={r.title}>{r.title}</span></TableCell>
                    <TableCell><RatingBadge rating={r.atDate!.rating} score={r.atDate!.score} /></TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{r.atDate!.scheduleImpactDays ?? "—"}</TableCell>
                    <TableCell className="text-xs">{r.activity ? <><span className="font-mono">{r.activity.activityId}</span> · TF {r.activity.totalFloat ?? "—"} d{r.activity.critical ? " · critical" : ""}</> : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
        <SectionCard title="Overdue Mitigation Actions" description={`Open or in progress with due date before ${formatDate(data.asOf)}.`}>
          {overdue.length === 0 ? (
            <NoData message="No overdue action." />
          ) : (
            <div className="max-h-72 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Due</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Risk</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overdue.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="text-xs font-semibold text-critical tabular-nums">{formatDate(a.dueDate)}</TableCell>
                      <TableCell className="max-w-64 truncate text-xs" title={a.action}>{a.action}</TableCell>
                      <TableCell className="text-xs">{a.owner}</TableCell>
                      <TableCell className="text-xs font-mono">{a.risk.code}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>
      </div>
      <SectionCard title="Risk Register" description="Click a risk for its review history and mitigation actions. Risks are closed, never deleted.">
        <RiskRegister data={data} />
      </SectionCard>
    </div>
  );
}
