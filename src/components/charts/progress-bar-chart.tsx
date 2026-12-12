"use client";

import { useMemo } from "react";
import type { GroupProgress } from "@/lib/domain/grouping";
import { scheduleVarianceHealth } from "@/lib/domain/kpis";
import { CHART_COLORS, HEALTH_CHART_COLORS } from "@/lib/theme/chart-colors";
import { AXIS_LABEL, LEGEND_BASE, round1, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

/** Horizontal planned vs actual progress bars per group (discipline, area, …). */
export function ProgressBarChart({ groups, ariaLabel, className }: { groups: GroupProgress[]; ariaLabel: string; className?: string }) {
  const option = useMemo(() => {
    const ordered = [...groups].reverse(); // first group on top
    return {
      grid: { left: 8, right: 40, top: 28, bottom: 8, containLabel: true },
      legend: { ...LEGEND_BASE, data: ["Planned", "Actual"] },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => `${v}%` },
      xAxis: { type: "value", min: 0, max: 100, axisLabel: { ...AXIS_LABEL, formatter: "{value}%" }, splitLine: SPLIT_LINE },
      yAxis: { type: "category", data: ordered.map((g) => g.key), axisLabel: { ...AXIS_LABEL, width: 150, overflow: "truncate" } },
      series: [
        {
          name: "Planned",
          type: "bar",
          barGap: "10%",
          data: ordered.map((g) => round1(g.planned)),
          itemStyle: { color: CHART_COLORS.planned },
        },
        {
          name: "Actual",
          type: "bar",
          data: ordered.map((g) => ({
            value: round1(g.actual),
            itemStyle: {
              color: HEALTH_CHART_COLORS[scheduleVarianceHealth(g.variance)],
            },
          })),
          itemStyle: { color: CHART_COLORS.actual },
          label: { show: true, position: "right", fontSize: 10, color: CHART_COLORS.axisText, formatter: "{c}%" },
        },
      ],
    };
  }, [groups]);
  const height = Math.max(180, groups.length * 34 + 50);
  return <EChart option={option} className={className} ariaLabel={ariaLabel} height={height} />;
}
