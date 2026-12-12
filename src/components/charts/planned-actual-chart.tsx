"use client";

import { useMemo } from "react";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { AXIS_LABEL, chartToolbox, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

export interface PlannedActualItem {
  label: string;
  planned: number | null;
  actual: number | null;
}

/** Horizontal Planned vs Actual bars (cumulative %, 0–100). */
export function PlannedActualChart({ items, fileName, ariaLabel }: { items: PlannedActualItem[]; fileName: string; ariaLabel: string }) {
  const option = useMemo(() => {
    const rows = [...items].reverse();
    return {
      grid: { left: 8, right: 44, top: 36, bottom: 24, containLabel: true },
      legend: { ...LEGEND_BASE, left: 0, data: ["Planned", "Actual"] },
      toolbox: chartToolbox(fileName),
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number | null | undefined) => (v === null || v === undefined ? "no data" : `${v.toFixed(1)} %`) },
      xAxis: { type: "value", min: 0, max: 100, name: "%", axisLabel: { ...AXIS_LABEL, formatter: "{value} %" }, splitLine: SPLIT_LINE },
      yAxis: { type: "category", data: rows.map((r) => r.label), axisLabel: { ...AXIS_LABEL, width: 170, overflow: "truncate" } },
      series: [
        {
          name: "Planned",
          type: "bar",
          barGap: "10%",
          data: rows.map((r) => (r.planned === null ? null : Math.round(r.planned * 10) / 10)),
          itemStyle: { color: CHART_COLORS.planned },
          label: { show: true, position: "right", fontSize: 10, color: CHART_COLORS.axisText, formatter: (p: { value: number | null }) => (p.value === null ? "" : `${p.value}%`) },
        },
        {
          name: "Actual",
          type: "bar",
          data: rows.map((r) => (r.actual === null ? null : Math.round(r.actual * 10) / 10)),
          itemStyle: { color: CHART_COLORS.actual },
          label: { show: true, position: "right", fontSize: 10, color: CHART_COLORS.navy, fontWeight: 600, formatter: (p: { value: number | null }) => (p.value === null ? "" : `${p.value}%`) },
        },
      ],
    };
  }, [items, fileName]);
  return <EChart option={option} height={Math.max(220, items.length * 46 + 70)} ariaLabel={ariaLabel} />;
}
