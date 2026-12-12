"use client";

import { useMemo, useState } from "react";
import { EChart } from "@/components/charts/echart";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { AnalysisRow, ScheduleAnalysis } from "@/lib/services/schedule/schedule-analysis-service";
import { cn } from "@/lib/utils";

type Filter = "ALL" | "CRITICAL" | "NEAR" | "NEGATIVE" | "DELAYED" | "LONGEST";
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "LONGEST", label: "Longest path" },
  { key: "CRITICAL", label: "Critical (website)" },
  { key: "NEAR", label: "Near critical" },
  { key: "NEGATIVE", label: "Negative float" },
  { key: "DELAYED", label: "Delayed" },
];

const DAY = 86_400_000;
const ms = (d: string | null | undefined) => (d ? Date.parse(`${d}T00:00:00Z`) : NaN);
const isMilestone = (r: AnalysisRow) => r.type === "START_MILESTONE" || r.type === "FINISH_MILESTONE";

function barDates(r: AnalysisRow) {
  const start = r.actualStart ?? r.website?.earlyStart ?? r.currentStart;
  const finish = r.actualFinish ?? r.website?.earlyFinish ?? r.currentFinish;
  return { start, finish };
}

export function GanttView({ analysis }: { analysis: ScheduleAnalysis }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [selected, setSelected] = useState<string | null>(analysis.longestPath.at(-1) ?? null);

  const rows = useMemo(() => {
    const lp = new Set(analysis.longestPath);
    return analysis.rows.filter((r) => {
      switch (filter) {
        case "ALL":
          return true;
        case "LONGEST":
          return lp.has(r.activityId);
        case "CRITICAL":
          return r.website?.critical;
        case "NEAR":
          return r.website?.nearCritical;
        case "NEGATIVE":
          return (r.website?.totalFloat ?? 0) < 0;
        case "DELAYED":
          return r.delayed;
      }
    });
  }, [analysis, filter]);

  const option = useMemo(() => {
    const data = rows.map((r, i) => {
      const { start, finish } = barDates(r);
      const color = r.status === "COMPLETED" ? CHART_COLORS.good : r.website?.critical ? CHART_COLORS.critical : r.website?.nearCritical ? CHART_COLORS.warning : CHART_COLORS.blue;
      const floatEnd = r.website && (r.website.totalFloat ?? 0) > 0 && r.website.lateFinish ? ms(r.website.lateFinish) + DAY : NaN;
      return {
        value: [i, ms(r.baselineStart), ms(r.baselineFinish) + DAY, ms(start), isMilestone(r) ? ms(start) : ms(finish) + DAY, r.physicalPct, isMilestone(r) ? 1 : 0, floatEnd],
        itemStyle: { color },
      };
    });
    const times = data.flatMap((d) => [d.value[1], d.value[2], d.value[3], d.value[4], d.value[7]]).filter((v) => Number.isFinite(v)) as number[];
    const minT = times.length ? Math.min(...times) - 7 * DAY : undefined;
    const maxT = times.length ? Math.max(...times) + 7 * DAY : undefined;
    const many = rows.length > 30;
    return {
      grid: { left: 210, right: 24, top: 36, bottom: many ? 30 : 24 },
      tooltip: {
        trigger: "item",
        backgroundColor: "#fff",
        borderColor: "#d9dfe8",
        textStyle: { color: "#0f1f3d", fontSize: 12 },
        formatter: (p: { dataIndex: number }) => {
          const r = rows[p.dataIndex]!;
          const w = r.website;
          return [
            `<b>${r.activityId}</b> ${r.name}`,
            `Status: ${r.status.replace("_", " ")} · ${r.physicalPct}%`,
            `Baseline: ${formatDate(r.baselineStart)} → ${formatDate(r.baselineFinish)}`,
            `Website early: ${formatDate(w?.remainingStart ?? w?.earlyStart)} → ${formatDate(w?.earlyFinish)}`,
            `Website late: ${formatDate(w?.lateStart)} → ${formatDate(w?.lateFinish)}`,
            `Total float: web ${w?.totalFloat ?? "—"} d · P6 ${r.p6.totalFloat ?? "—"} d`,
          ].join("<br/>");
        },
      },
      dataZoom: many
        ? [
            { type: "slider", yAxisIndex: 0, right: 2, width: 14, startValue: 0, endValue: 29, filterMode: "weakFilter", showDetail: false },
            { type: "inside", yAxisIndex: 0, filterMode: "weakFilter", zoomOnMouseWheel: false, moveOnMouseWheel: true },
          ]
        : [],
      xAxis: { type: "time", position: "top", min: minT, max: maxT, axisLabel: { color: CHART_COLORS.axisText, fontSize: 11 }, splitLine: { lineStyle: { color: CHART_COLORS.gridLine } } },
      yAxis: {
        type: "category",
        inverse: true,
        data: rows.map((r) => `${r.activityId}  ${r.name}`),
        axisLabel: { color: CHART_COLORS.axisText, fontSize: 11, width: 196, overflow: "truncate" },
        axisTick: { show: false },
      },
      series: [
        {
          type: "custom",
          encode: { x: [1, 2, 3, 4, 7], y: 0 },
          data,
          renderItem: (
            params: { coordSys: { x: number; width: number } },
            api: { value: (i: number) => number; coord: (v: [number, number]) => [number, number]; size: (v: [number, number]) => [number, number]; style: (o?: object) => Record<string, unknown>; visual: (k: string) => string },
          ) => {
            const idx = api.value(0);
            const y = api.coord([0, idx])[1];
            const band = api.size([0, 1])[1];
            const color = api.visual("color");
            const children: object[] = [];
            const x = (v: number) => api.coord([v, idx])[0];
            if (Number.isFinite(api.value(1)) && Number.isFinite(api.value(2))) {
              children.push({ type: "rect", shape: { x: x(api.value(1)), y: y + band * 0.18, width: Math.max(2, x(api.value(2)) - x(api.value(1))), height: band * 0.16 }, style: { fill: CHART_COLORS.grey, opacity: 0.8 } });
            }
            const s = api.value(3);
            const e = api.value(4);
            if (Number.isFinite(s) && api.value(6) === 1) {
              const cx = x(s);
              const h = band * 0.3;
              children.push({ type: "polygon", shape: { points: [[cx, y - h], [cx + h, y], [cx, y + h], [cx - h, y]] }, style: { fill: color, stroke: "#fff" } });
            } else if (Number.isFinite(s) && Number.isFinite(e)) {
              const w = Math.max(2, x(e) - x(s));
              children.push({ type: "rect", shape: { x: x(s), y: y - band * 0.3, width: w, height: band * 0.42, r: 2 }, style: { fill: color, opacity: 0.35 } });
              const pct = Math.max(0, Math.min(100, api.value(5))) / 100;
              if (pct > 0) children.push({ type: "rect", shape: { x: x(s), y: y - band * 0.3, width: w * pct, height: band * 0.42, r: 2 }, style: { fill: color } });
              const f = api.value(7);
              if (Number.isFinite(f) && f > e) {
                children.push({ type: "line", shape: { x1: x(e), y1: y - band * 0.09, x2: x(f), y2: y - band * 0.09 }, style: { stroke: CHART_COLORS.axisText, lineDash: [3, 3], lineWidth: 1 } });
                children.push({ type: "line", shape: { x1: x(f), y1: y - band * 0.22, x2: x(f), y2: y + band * 0.04 }, style: { stroke: CHART_COLORS.axisText, lineWidth: 1 } });
              }
            }
            void params;
            return { type: "group", children };
          },
          markLine: analysis.dataDate
            ? { symbol: "none", silent: true, label: { formatter: `Data Date ${formatDate(analysis.dataDate)}`, color: CHART_COLORS.critical, fontSize: 11 }, lineStyle: { color: CHART_COLORS.critical, type: "dashed" }, data: [{ xAxis: ms(analysis.dataDate) }] }
            : undefined,
        },
      ],
    };
  }, [rows, analysis.dataDate]);

  const sel = analysis.rows.find((r) => r.activityId === selected) ?? null;
  const preds = analysis.relationships.filter((r) => r.successor === selected);
  const succs = analysis.relationships.filter((r) => r.predecessor === selected);
  const nameOf = (id: string) => analysis.rows.find((r) => r.activityId === id)?.name ?? "(unknown activity)";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Gantt filter" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn("rounded-md border px-2.5 py-1 text-xs", filter === f.key ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground")}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-5 bg-[#9aa7b8]" /> Baseline</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-5 rounded-sm bg-[#2f5ea8]" /> Current (filled = progress)</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-5 rounded-sm bg-[#c62828]" /> Critical</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-5 rounded-sm bg-[#e67e00]" /> Near critical</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-5 rounded-sm bg-[#2e7d32]" /> Completed</span>
          <span className="flex items-center gap-1">◆ Milestone</span>
          <span className="flex items-center gap-1"><span className="inline-block w-5 border-t border-dashed border-[#5b6b82]" />| Total float</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No activity matches this filter.</p>
      ) : (
        <EChart
          option={option}
          height={Math.min(rows.length, 30) * 26 + 70}
          ariaLabel={`Gantt chart of ${rows.length} activities with baseline, current bars, progress, critical highlight and total float`}
          onClick={(e) => setSelected(rows[e.dataIndex]?.activityId ?? null)}
        />
      )}
      <p className="text-xs text-muted-foreground">Click a bar to see its predecessors and successors. Bars use the website CPM early dates (actual dates once started).</p>

      {sel && (
        <div className="space-y-3 rounded-lg border bg-background p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold">{sel.activityId}</span>
            <span className="text-sm">{sel.name}</span>
            {sel.website?.critical && <Badge className="bg-critical text-white">Critical (website)</Badge>}
            {sel.website?.nearCritical && <Badge className="bg-warning text-white">Near critical</Badge>}
            {sel.p6.critical && <Badge variant="outline">P6 critical flag</Badge>}
            {sel.website?.onLongestPath && <Badge variant="outline">Longest path</Badge>}
            <span className="ml-auto text-xs text-muted-foreground">
              TF web {sel.website?.totalFloat ?? "—"} d · P6 {sel.p6.totalFloat ?? "—"} d · FF web {sel.website?.freeFloat ?? "—"} d
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {[{ title: `Predecessors (${preds.length})`, list: preds, other: (r: (typeof preds)[number]) => r.predecessor }, { title: `Successors (${succs.length})`, list: succs, other: (r: (typeof succs)[number]) => r.successor }].map((g) => (
              <div key={g.title}>
                <h4 className="mb-1 text-xs font-semibold text-primary uppercase">{g.title}</h4>
                {g.list.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None.</p>
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Activity</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead className="text-right">Lag</TableHead>
                          <TableHead className="text-right">Rel. free float</TableHead>
                          <TableHead>Driving</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {g.list.map((r) => (
                          <TableRow key={`${r.predecessor}-${r.successor}`} className="cursor-pointer" onClick={() => setSelected(g.other(r))}>
                            <TableCell>
                              <span className="font-mono text-xs">{g.other(r)}</span> <span className="block max-w-44 truncate text-xs text-muted-foreground" title={nameOf(g.other(r))}>{nameOf(g.other(r))}</span>
                            </TableCell>
                            <TableCell>{r.type}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.lag}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.freeFloat ?? "—"}</TableCell>
                            <TableCell>{r.driving ? <Badge className="bg-primary text-primary-foreground">Driving</Badge> : ""}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
