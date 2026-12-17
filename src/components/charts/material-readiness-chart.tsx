"use client";

import { useMemo } from "react";
import type { ReadinessCurvePoint } from "@/lib/domain/materials/material-readiness";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { IsoDate } from "@/lib/types/project";
import { AXIS_LABEL, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

/** Material readiness curve (item counts): items needed by date, fully received, forecast by ETA. */
export function MaterialReadinessChart({ points, dataDate, className }: { points: ReadinessCurvePoint[]; dataDate: IsoDate; className?: string }) {
  const option = useMemo(
    () => ({
      grid: { left: 44, right: 16, top: 32, bottom: 28 },
      legend: { ...LEGEND_BASE, data: ["Items needed", "Items received", "Forecast (ETA)"] },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", valueFormatter: (v: number | null) => (v === null || v === undefined ? "—" : `${v} items`) },
      xAxis: { type: "category", data: points.map((p) => p.date), boundaryGap: false, axisLabel: { ...AXIS_LABEL, formatter: (v: string) => formatDate(v) } },
      yAxis: { type: "value", minInterval: 1, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
      series: [
        {
          name: "Items needed",
          type: "line",
          step: "end",
          showSymbol: false,
          data: points.map((p) => p.required),
          lineStyle: { color: CHART_COLORS.planned, width: 2 },
          itemStyle: { color: CHART_COLORS.planned },
          markLine: {
            symbol: "none",
            label: { formatter: "Data date", color: CHART_COLORS.axisText, fontSize: 10 },
            lineStyle: { color: CHART_COLORS.critical, type: "dashed" },
            data: [{ xAxis: dataDate }],
          },
        },
        {
          name: "Items received",
          type: "line",
          step: "end",
          showSymbol: false,
          data: points.map((p) => p.received),
          lineStyle: { color: CHART_COLORS.actual, width: 2.5 },
          itemStyle: { color: CHART_COLORS.actual },
        },
        {
          name: "Forecast (ETA)",
          type: "line",
          step: "end",
          showSymbol: false,
          data: points.map((p) => p.forecast),
          lineStyle: { color: CHART_COLORS.forecast, width: 2, type: "dashed" },
          itemStyle: { color: CHART_COLORS.forecast },
        },
      ],
    }),
    [points, dataDate],
  );
  return <EChart option={option} className={className} ariaLabel="Material readiness: items needed, received and forecast" />;
}
