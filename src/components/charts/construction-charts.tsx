"use client";

import { useMemo } from "react";
import type { TrendPoint } from "@/lib/domain/construction/quantities";
import { formatDate } from "@/lib/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { AXIS_LABEL, chartToolbox, LEGEND_BASE, SPLIT_LINE, TOOLTIP_BASE } from "./chart-base";
import { EChart } from "./echart";

/** Quantity-based construction progress per discipline (earned ÷ planned manhours, %). */
export function EarnedProgressChart({ items, fileName }: { items: Array<{ label: string; percent: number | null; productivityFactor: number | null }>; fileName: string }) {
  const option = useMemo(() => {
    const rows = [...items].reverse();
    return {
      grid: { left: 8, right: 56, top: 28, bottom: 20, containLabel: true },
      toolbox: chartToolbox(fileName),
      tooltip: {
        ...TOOLTIP_BASE,
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (p: Array<{ dataIndex: number }>) => {
          const r = rows[p[0]!.dataIndex]!;
          return `<b>${r.label}</b><br/>Progress: ${r.percent === null ? "no quantities" : `${r.percent.toFixed(1)} %`}<br/>Productivity factor: ${r.productivityFactor === null ? "—" : r.productivityFactor.toFixed(2)}`;
        },
      },
      xAxis: { type: "value", min: 0, max: 100, axisLabel: { ...AXIS_LABEL, formatter: "{value} %" }, splitLine: SPLIT_LINE },
      yAxis: { type: "category", data: rows.map((r) => (r.percent === null ? `${r.label} (no quantities)` : r.label)), axisLabel: AXIS_LABEL },
      series: [
        {
          type: "bar",
          data: rows.map((r) => (r.percent === null ? null : Math.round(r.percent * 10) / 10)),
          itemStyle: { color: CHART_COLORS.actual },
          label: { show: true, position: "right", fontSize: 10, color: CHART_COLORS.navy, formatter: (p: { value: number | null }) => (p.value === null ? "" : `${p.value}%`) },
        },
      ],
    };
  }, [items, fileName]);
  return <EChart option={option} height={Math.max(220, items.length * 32 + 60)} ariaLabel="Construction progress by discipline, earned manhours percent" />;
}

/** Productivity factor trend (earned ÷ actual manhours) with the manhours per period. */
export function ProductivityTrendChart({ points, fileName }: { points: TrendPoint[]; fileName: string }) {
  const option = useMemo(
    () => ({
      grid: { left: 56, right: 56, top: 56, bottom: 56 },
      legend: { ...LEGEND_BASE, left: 0, data: ["Earned MH", "Actual MH", "Productivity factor"] },
      toolbox: chartToolbox(fileName),
      tooltip: { ...TOOLTIP_BASE, trigger: "axis" },
      dataZoom: [{ type: "slider", height: 14, bottom: 6 }],
      xAxis: { type: "category", data: points.map((p) => formatDate(p.date)), axisLabel: AXIS_LABEL },
      yAxis: [
        { type: "value", name: "Manhours", nameGap: 14, nameTextStyle: { color: CHART_COLORS.axisText, fontSize: 11, align: "left" }, axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE },
        { type: "value", name: "PF (earned ÷ actual)", nameGap: 14, nameTextStyle: { color: CHART_COLORS.axisText, fontSize: 11, align: "right" }, min: (v: { min: number }) => Math.max(0, Math.floor(Math.min(v.min, 1) * 10) / 10 - 0.1), max: (v: { max: number }) => Math.ceil(Math.max(v.max, 1) * 10) / 10 + 0.1, axisLabel: AXIS_LABEL, splitLine: { show: false } },
      ],
      series: [
        { name: "Earned MH", type: "bar", data: points.map((p) => Math.round(p.earnedManhours)), itemStyle: { color: CHART_COLORS.lightBlue } },
        { name: "Actual MH", type: "bar", data: points.map((p) => Math.round(p.actualManhours)), itemStyle: { color: CHART_COLORS.grey } },
        {
          name: "Productivity factor",
          type: "line",
          yAxisIndex: 1,
          showSymbol: false,
          data: points.map((p) => (p.productivityFactor === null ? null : Math.round(p.productivityFactor * 100) / 100)),
          lineStyle: { color: CHART_COLORS.navy, width: 2.5 },
          itemStyle: { color: CHART_COLORS.navy },
          markLine: { symbol: "none", silent: true, label: { formatter: "PF 1.0 (norm)", fontSize: 10 }, lineStyle: { color: CHART_COLORS.good, type: "dashed" }, data: [{ yAxis: 1 }] },
        },
      ],
    }),
    [points, fileName],
  );
  return <EChart option={option} height={320} ariaLabel="Productivity trend: earned and actual manhours per period and productivity factor" />;
}

/** Workfront readiness: activities per condition (ready / not ready / not applicable). */
export function ReadinessByConditionChart({ rows, fileName }: { rows: Array<{ label: string; ready: number; notReady: number; notApplicable: number; notAssessed: number }>; fileName: string }) {
  const option = useMemo(() => {
    const r = [...rows].reverse();
    const series = (name: string, key: "ready" | "notReady" | "notApplicable" | "notAssessed", color: string) => ({ name, type: "bar", stack: "c", data: r.map((x) => x[key]), itemStyle: { color } });
    return {
      grid: { left: 8, right: 16, top: 36, bottom: 20, containLabel: true },
      legend: { ...LEGEND_BASE, left: 0, data: ["Ready", "Not ready", "Not assessed", "Not applicable"] },
      toolbox: chartToolbox(fileName),
      tooltip: { ...TOOLTIP_BASE, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => `${v} activities` },
      xAxis: { type: "value", name: "Activities", axisLabel: AXIS_LABEL, splitLine: SPLIT_LINE, minInterval: 1 },
      yAxis: { type: "category", data: r.map((x) => x.label), axisLabel: AXIS_LABEL },
      series: [
        series("Ready", "ready", CHART_COLORS.good),
        series("Not ready", "notReady", CHART_COLORS.critical),
        series("Not assessed", "notAssessed", CHART_COLORS.warning),
        series("Not applicable", "notApplicable", CHART_COLORS.grey),
      ],
    };
  }, [rows, fileName]);
  return <EChart option={option} height={Math.max(240, rows.length * 34 + 70)} ariaLabel="Workfront readiness by condition" />;
}
