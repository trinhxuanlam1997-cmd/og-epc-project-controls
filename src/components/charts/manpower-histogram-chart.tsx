"use client";

import { useMemo } from "react";
import type { ManpowerChartData } from "@/lib/services/analytics-service";
import { formatDate } from "@/lib/format";
import { CHART_COLORS, SERIES_COLORS } from "@/lib/theme/chart-colors";
import type { IsoDate } from "@/lib/types/project";
import { AXIS_LABEL, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

/** Weekly manpower: actual headcount stacked by group (to cut-off) and planned total line. */
export function ManpowerHistogramChart({
  data,
  reportingDate,
  className,
}: {
  data: ManpowerChartData;
  reportingDate: IsoDate;
  className?: string;
}) {
  const option = useMemo(
    () => ({
      grid: { left: 48, right: 16, top: 48, bottom: 28 },
      legend: { ...LEGEND_BASE, data: [...data.groups.map((g) => `Actual – ${g}`), "Planned"] },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: {
        type: "category",
        data: data.weeks.map((w) => w.date),
        axisLabel: { ...AXIS_LABEL, formatter: (v: string) => formatDate(v) },
      },
      yAxis: { type: "value", name: "Headcount", nameTextStyle: AXIS_LABEL, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
      series: [
        ...data.groups.map((group, i) => ({
          name: `Actual – ${group}`,
          type: "bar",
          stack: "actual",
          barMaxWidth: 14,
          data: data.weeks.map((w) => (w.actualByGroup ? (w.actualByGroup[group] ?? 0) : null)),
          itemStyle: { color: SERIES_COLORS[i % SERIES_COLORS.length] },
        })),
        {
          name: "Planned",
          type: "line",
          step: "middle",
          showSymbol: false,
          data: data.weeks.map((w) => w.planned),
          lineStyle: { color: CHART_COLORS.forecast, width: 2 },
          itemStyle: { color: CHART_COLORS.forecast },
          markLine: {
            symbol: "none",
            label: { formatter: "Cut-off", color: CHART_COLORS.axisText, fontSize: 10 },
            lineStyle: { color: CHART_COLORS.critical, type: "dashed" },
            data: [{ xAxis: reportingDate }],
          },
        },
      ],
    }),
    [data, reportingDate],
  );
  return <EChart option={option} className={className} ariaLabel="Weekly manpower histogram: actual by phase and planned total" />;
}
