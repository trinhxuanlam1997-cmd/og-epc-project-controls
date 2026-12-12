"use client";

import { useMemo } from "react";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { AXIS_LABEL, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

export interface CountBar {
  label: string;
  count: number;
  /** Optional bar colour override. */
  color?: string;
}

/** Simple vertical bar chart of counts (e.g. float distribution). */
export function CountBarChart({ bars, ariaLabel, seriesName, className }: { bars: CountBar[]; ariaLabel: string; seriesName: string; className?: string }) {
  const option = useMemo(
    () => ({
      grid: { left: 40, right: 16, top: 16, bottom: 28 },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "category", data: bars.map((b) => b.label), axisLabel: AXIS_LABEL },
      yAxis: { type: "value", minInterval: 1, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
      series: [
        {
          name: seriesName,
          type: "bar",
          barMaxWidth: 40,
          data: bars.map((b) => ({ value: b.count, itemStyle: { color: b.color ?? CHART_COLORS.navy } })),
          label: { show: true, position: "top", fontSize: 11, color: CHART_COLORS.axisText },
        },
      ],
    }),
    [bars, seriesName],
  );
  return <EChart option={option} className={className} ariaLabel={ariaLabel} />;
}
