"use client";

import { useMemo } from "react";
import type { RiskTrendPoint } from "@/lib/domain/risks/risk-register";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { AXIS_LABEL, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE, chartToolbox } from "./chart-base";
import { EChart } from "./echart";

export const RATING_COLORS = { EXTREME: "#8e1b1b", HIGH: CHART_COLORS.critical, MEDIUM: CHART_COLORS.warning, LOW: CHART_COLORS.good } as const;

/** Active risks by rating per period (stacked bars) and expected schedule delay (line, right axis). */
export function RiskTrendChart({ points, className }: { points: RiskTrendPoint[]; className?: string }) {
  const option = useMemo(() => {
    const bar = (name: string, key: "extreme" | "high" | "medium" | "low", color: string) => ({ name, type: "bar", stack: "risks", barMaxWidth: 28, data: points.map((p) => p[key]), itemStyle: { color } });
    return {
      toolbox: chartToolbox("risk-trend"),
      grid: { left: 40, right: 48, top: 34, bottom: 28 },
      legend: { ...LEGEND_BASE, data: ["Extreme", "High", "Medium", "Low", "Expected delay (d)"] },
      tooltip: { ...TOOLTIP_BASE, trigger: "axis" },
      xAxis: { type: "category", data: points.map((p) => p.date), axisLabel: { ...AXIS_LABEL, formatter: (v: string) => formatDate(v) } },
      yAxis: [
        { type: "value", name: "Risks", minInterval: 1, nameTextStyle: AXIS_LABEL, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
        { type: "value", name: "Days", nameTextStyle: AXIS_LABEL, axisLabel: AXIS_LABEL, splitLine: { show: false } },
      ],
      series: [
        bar("Extreme", "extreme", RATING_COLORS.EXTREME),
        bar("High", "high", RATING_COLORS.HIGH),
        bar("Medium", "medium", RATING_COLORS.MEDIUM),
        bar("Low", "low", RATING_COLORS.LOW),
        { name: "Expected delay (d)", type: "line", yAxisIndex: 1, showSymbol: true, symbolSize: 5, data: points.map((p) => p.expectedDelayDays), lineStyle: { color: CHART_COLORS.navy, width: 2 }, itemStyle: { color: CHART_COLORS.navy } },
      ],
    };
  }, [points]);
  return <EChart option={option} className={className} ariaLabel="Risk trend: active risks by rating and expected schedule delay per month" />;
}
