import { MaterialReadinessChart } from "@/components/charts/material-readiness-chart";
import { loadConstruction } from "@/components/modules/construction/load";
import { ConstructionPageFrame } from "@/components/modules/construction/page-frame";
import { MaterialRegister, MaterialStatusBadge } from "@/components/modules/materials/material-register";
import type { PageProps } from "@/components/modules/module-page";
import { KpiCard } from "@/components/shared/kpi-card";
import { NoData } from "@/components/shared/no-data";
import { SectionCard } from "@/components/shared/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { lookAheadShortages } from "@/lib/domain/materials/material-readiness";
import { formatDate, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const LOOK_AHEAD_WEEKS = 4;

export default async function MaterialReadinessPage({ searchParams }: PageProps) {
  const load = await loadConstruction(await searchParams);
  return (
    <ConstructionPageFrame title="Material Readiness" description="MTO items against construction need dates: receipts, issues, shortages and ETA per activity." load={load}>
      {(data) => {
        const { items, statusCounts, byDiscipline, curve } = data.materials;
        const dataDate = data.project.dataDate;
        const ready = statusCounts.READY;
        const lookAhead = dataDate ? lookAheadShortages(items, dataDate, LOOK_AHEAD_WEEKS) : [];
        const activitiesShort = new Set(items.filter((m) => m.metrics.status !== "READY").map((m) => m.activity.id));
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <KpiCard label="Items Ready" value={items.length ? `${((ready / items.length) * 100).toFixed(0)}%` : "—"} detail={`${ready} of ${items.length} items fully received`} health={items.length && ready < items.length ? "warning" : "good"} />
              <KpiCard label="Late" value={String(statusCounts.LATE)} detail="Short at / after the need date" health={statusCounts.LATE ? "critical" : "good"} />
              <KpiCard label="At Risk" value={String(statusCounts.AT_RISK + statusCounts.NO_NEED_DATE)} detail="No ETA, ETA after need date or passed" health={statusCounts.AT_RISK + statusCounts.NO_NEED_DATE ? "warning" : "good"} />
              <KpiCard label={`Short in ${LOOK_AHEAD_WEEKS} Weeks`} value={String(lookAhead.length)} detail="Needed by the look-ahead end, not ready" health={lookAhead.length ? "warning" : "good"} />
              <KpiCard label="Activities Short" value={String(activitiesShort.size)} detail="Activities with an item not ready" />
            </div>
            <div className="grid gap-4 xl:grid-cols-3">
              <SectionCard title="Material Readiness Curve" description="Items needed by need date vs items fully received; forecast assumes each shortage arrives on its ETA." className="xl:col-span-2">
                {curve.length && dataDate ? <MaterialReadinessChart points={curve} dataDate={dataDate} className="h-72" /> : <NoData message="No material item with dates yet." />}
              </SectionCard>
              <SectionCard title="By Discipline" description="Discipline of the activity needing the material.">
                {byDiscipline.length === 0 ? (
                  <NoData message="No material item yet." />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Discipline</TableHead>
                        <TableHead className="text-right">Items</TableHead>
                        <TableHead className="text-right">Ready</TableHead>
                        <TableHead className="text-right">Late</TableHead>
                        <TableHead className="text-right">At risk</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {byDiscipline.map((d) => (
                        <TableRow key={d.key}>
                          <TableCell className="text-xs">{d.label}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{d.items}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{formatNumber((d.ready / d.items) * 100, 0)}%</TableCell>
                          <TableCell className={d.late ? "text-right text-xs font-semibold text-critical tabular-nums" : "text-right text-xs tabular-nums"}>{d.late}</TableCell>
                          <TableCell className={d.atRisk ? "text-right text-xs font-semibold text-warning tabular-nums" : "text-right text-xs tabular-nums"}>{d.atRisk}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </SectionCard>
            </div>
            <SectionCard title={`Shortage Look-ahead (${LOOK_AHEAD_WEEKS} weeks)`} description={dataDate ? `Items not ready and needed on or before ${formatDate(dataDate)} + ${LOOK_AHEAD_WEEKS} weeks, worst first.` : "Set the project data date to see the look-ahead."}>
              {lookAhead.length === 0 ? (
                <NoData message="No shortage in the look-ahead window." />
              ) : (
                <div className="max-h-80 overflow-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Need date</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead>Activity</TableHead>
                        <TableHead className="text-right">TF (d)</TableHead>
                        <TableHead className="text-right">Shortage</TableHead>
                        <TableHead>ETA</TableHead>
                        <TableHead>Supplier / PO</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lookAhead.map((m) => (
                        <TableRow key={m.id}>
                          <TableCell className="text-xs">{formatDate(m.needDate)}</TableCell>
                          <TableCell className="text-xs">
                            <span className="font-mono">{m.code}</span> · {m.description}
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-mono">{m.activity.activityId}</span> · {m.activity.name}
                          </TableCell>
                          <TableCell className={m.activity.critical ? "text-right text-xs font-semibold text-critical tabular-nums" : "text-right text-xs tabular-nums"}>{m.activity.totalFloat ?? "—"}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {formatNumber(m.metrics.shortage, 2)} {m.uom}
                          </TableCell>
                          <TableCell className="text-xs">{formatDate(m.eta)}</TableCell>
                          <TableCell className="text-xs">
                            {m.supplier ?? "—"}
                            {m.poNumber ? ` · ${m.poNumber}` : ""}
                          </TableCell>
                          <TableCell>
                            <MaterialStatusBadge status={m.metrics.status} reason={m.metrics.atRiskReason} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </SectionCard>
            <SectionCard title="Material Register (MTO)" description="Click an item for its receipts, issues and returns.">
              <MaterialRegister data={data} />
            </SectionCard>
          </div>
        );
      }}
    </ConstructionPageFrame>
  );
}
