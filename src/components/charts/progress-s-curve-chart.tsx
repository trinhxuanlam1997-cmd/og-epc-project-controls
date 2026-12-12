"use client";

import { useMemo } from "react";
import type { SCurvePoint4 } from "@/lib/domain/dashboard/s-curve";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { IsoDate } from "@/lib/types/project";
import { AXIS_LABEL, chartToolbox, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

/** Cumulative progress S-curve: baseline, current planned, actual and forecast with the data date line. */
export function ProgressSCurveChart({ points, dataDate, fileName }: { points: SCurvePoint4[]; dataDate: IsoDate; fileName: string }) {
  const option = useMemo(
    () => ({
      grid: { left: 52, right: 20, top: 64, bottom: 64 },
      legend: { ...LEGEND_BASE, left: 0, data: ["Baseline", "Current Planned", "Actual", "Forecast"] },
      toolbox: chartToolbox(fileName),
      tooltip: {
        ...TOOLTIP_BASE,
        trigger: "axis",
        valueFormatter: (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(1)} %`),
      },
      dataZoom: [{ type: "slider", height: 16, bottom: 8, labelFormatter: (_: number, v: string) => v }],
      xAxis: {
        type: "category",
        name: "Date",
        nameLocation: "middle",
        nameGap: 26,
        nameTextStyle: { color: CHART_COLORS.axisText, fontSize: 11 },
        data: points.map((p) => formatDate(p.date)),
        boundaryGap: false,
        axisLabel: AXIS_LABEL,
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        name: "Cumulative progress (%)",
        nameGap: 16,
        nameTextStyle: { color: CHART_COLORS.axisText, fontSize: 11, align: "left" },
        axisLabel: { ...AXIS_LABEL, formatter: "{value} %" },
        splitLine: SPLIT_LINE,
      },
      series: [
        {
          name: "Baseline",
          type: "line",
          showSymbol: false,
          data: points.map((p) => r1(p.baseline)),
          lineStyle: { color: CHART_COLORS.planned, width: 2 },
          itemStyle: { color: CHART_COLORS.planned },
          markLine: {
            symbol: "none",
            label: { formatter: `Data Date ${formatDate(dataDate)}`, color: CHART_COLORS.critical, fontSize: 11, fontWeight: 600 },
            lineStyle: { color: CHART_COLORS.critical, type: "dashed", width: 1.5 },
            data: [{ xAxis: formatDate(dataDate) }],
          },
        },
        {
          name: "Current Planned",
          type: "line",
          showSymbol: false,
          data: points.map((p) => r1(p.currentPlanned)),
          lineStyle: { color: CHART_COLORS.lightBlue, width: 2, type: "dotted" },
          itemStyle: { color: CHART_COLORS.lightBlue },
        },
        {
          name: "Actual",
          type: "line",
          // A single recorded period would be invisible as a line: show the points.
          showSymbol: points.filter((p) => p.actual !== null).length <= 3,
          symbolSize: 7,
          data: points.map((p) => r1(p.actual)),
          lineStyle: { color: CHART_COLORS.actual, width: 3 },
          itemStyle: { color: CHART_COLORS.actual },
        },
        {
          name: "Forecast",
          type: "line",
          showSymbol: false,
          data: points.map((p) => r1(p.forecast)),
          lineStyle: { color: CHART_COLORS.forecast, width: 2, type: "dashed" },
          itemStyle: { color: CHART_COLORS.forecast },
        },
      ],
    }),
    [points, dataDate, fileName],
  );
  return <EChart option={option} height={380} ariaLabel={`Cumulative progress S-curve with baseline, current planned, actual and forecast; data date ${formatDate(dataDate)}`} />;
}
