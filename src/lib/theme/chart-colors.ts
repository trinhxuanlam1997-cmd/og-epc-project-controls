import type { Health } from "@/lib/domain/kpis";

/** Chart palette mirroring the CSS theme in src/app/globals.css (ECharts needs literal colours). */
export const CHART_COLORS = {
  navy: "#0b2a5b",
  blue: "#2f5ea8",
  lightBlue: "#8fb3e8",
  grey: "#9aa7b8",
  gridLine: "#e3e8ef",
  axisText: "#5b6b82",
  good: "#2e7d32",
  warning: "#e67e00",
  critical: "#c62828",
  planned: "#9aa7b8",
  actual: "#0b2a5b",
  forecast: "#e67e00",
} as const;

/** Colours for stacked series (e.g. manpower by phase), in phase order. */
export const SERIES_COLORS = ["#0b2a5b", "#2f5ea8", "#5b8fd6", "#2e7d32", "#7a9a3a"] as const;

export const HEALTH_CHART_COLORS: Record<Health, string> = {
  good: CHART_COLORS.good,
  warning: CHART_COLORS.warning,
  critical: CHART_COLORS.critical,
  neutral: CHART_COLORS.navy,
};
