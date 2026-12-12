"use client";

import { useMemo } from "react";
import type { SCurvePoint } from "@/lib/domain/s-curve";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { IsoDate } from "@/lib/types/project";
import { AXIS_LABEL, LEGEND_BASE, round1, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

export function SCurveChart({ points, reportingDate, className }: { points: SCurvePoint[]; reportingDate: IsoDate; className?: string }) {
  const option = useMemo(
    () => ({
      grid: { left: 44, right: 16, top: 32, bottom: 28 },
      legend: { ...LEGEND_BASE, data: ["Planned", "Actual", "Forecast"] },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", valueFormatter: (v: number | null) => (v === null || v === undefined ? "—" : `${v}%`) },
      xAxis: {
        type: "category",
        data: points.map((p) => p.date),
        boundaryGap: false,
        axisLabel: { ...AXIS_LABEL, formatter: (v: string) => formatDate(v) },
      },
      yAxis: { type: "value", min: 0, max: 100, axisLabel: { ...AXIS_LABEL, formatter: "{value}%" }, splitLine: SPLIT_LINE },
      series: [
        {
          name: "Planned",
          type: "line",
          showSymbol: false,
          data: points.map((p) => round1(p.planned)),
          lineStyle: { color: CHART_COLORS.planned, width: 2 },
          itemStyle: { color: CHART_COLORS.planned },
          markLine: {
            symbol: "none",
            label: { formatter: "Cut-off", color: CHART_COLORS.axisText, fontSize: 10 },
            lineStyle: { color: CHART_COLORS.critical, type: "dashed" },
            data: [{ xAxis: reportingDate }],
          },
        },
        {
          name: "Actual",
          type: "line",
          showSymbol: false,
          data: points.map((p) => round1(p.actual)),
          lineStyle: { color: CHART_COLORS.actual, width: 2.5 },
          itemStyle: { color: CHART_COLORS.actual },
        },
        {
          name: "Forecast",
          type: "line",
          showSymbol: false,
          data: points.map((p) => round1(p.forecast)),
          lineStyle: { color: CHART_COLORS.forecast, width: 2, type: "dashed" },
          itemStyle: { color: CHART_COLORS.forecast },
        },
      ],
    }),
    [points, reportingDate],
  );
  return <EChart option={option} className={className} ariaLabel="Cumulative progress S-curve: planned, actual and forecast" />;
}
