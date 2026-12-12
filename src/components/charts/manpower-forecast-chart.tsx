"use client";

import { useMemo } from "react";
import type { ManpowerPoint } from "@/lib/domain/dashboard/manpower";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { IsoDate } from "@/lib/types/project";
import { AXIS_LABEL, chartToolbox, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

/** Manpower histogram: planned line, actual bars (to the data date), forecast bars (after it). */
export function ManpowerForecastChart({ points, dataDate, monthly, fileName }: { points: ManpowerPoint[]; dataDate: IsoDate; monthly: boolean; fileName: string }) {
  const option = useMemo(() => {
    const unit = monthly ? "avg persons" : "persons";
    const markDate = points.find((p) => p.date >= dataDate)?.date ?? points.at(-1)?.date;
    return {
      grid: { left: 52, right: 20, top: 64, bottom: 64 },
      legend: { ...LEGEND_BASE, left: 0, data: ["Planned", "Actual", "Forecast"] },
      toolbox: chartToolbox(fileName),
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", valueFormatter: (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v} ${unit}`) },
      dataZoom: [{ type: "slider", height: 16, bottom: 8, labelFormatter: (_: number, v: string) => v }],
      xAxis: { type: "category", data: points.map((p) => formatDate(p.date)), axisLabel: AXIS_LABEL },
      yAxis: { type: "value", name: monthly ? "Headcount (monthly average)" : "Headcount (persons)", nameGap: 16, nameTextStyle: { color: CHART_COLORS.axisText, fontSize: 11, align: "left" }, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
      series: [
        {
          name: "Actual",
          type: "bar",
          stack: "headcount",
          data: points.map((p) => p.actual),
          itemStyle: { color: CHART_COLORS.actual },
          markLine: markDate
            ? { symbol: "none", label: { formatter: `Data Date ${formatDate(dataDate)}`, color: CHART_COLORS.critical, fontSize: 11 }, lineStyle: { color: CHART_COLORS.critical, type: "dashed" }, data: [{ xAxis: formatDate(markDate) }] }
            : undefined,
        },
        { name: "Forecast", type: "bar", stack: "headcount", data: points.map((p) => p.forecast), itemStyle: { color: CHART_COLORS.forecast, opacity: 0.75 } },
        { name: "Planned", type: "line", showSymbol: false, step: "middle", data: points.map((p) => p.planned), lineStyle: { color: CHART_COLORS.grey, width: 2 }, itemStyle: { color: CHART_COLORS.grey } },
      ],
    };
  }, [points, dataDate, monthly, fileName]);
  return <EChart option={option} height={340} ariaLabel={`Manpower histogram, planned / actual / forecast headcount, data date ${formatDate(dataDate)}`} />;
}
