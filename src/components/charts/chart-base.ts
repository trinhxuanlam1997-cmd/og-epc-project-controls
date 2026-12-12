import { CHART_COLORS } from "@/lib/theme/chart-colors";

export const AXIS_LABEL = { color: CHART_COLORS.axisText, fontSize: 11 };
export const SPLIT_LINE = { lineStyle: { color: CHART_COLORS.gridLine } };
export const TOOLTIP_BASE = {
  backgroundColor: "#ffffff",
  borderColor: "#d9dfe8",
  textStyle: { color: "#0f1f3d", fontSize: 12 },
};
export const LEGEND_BASE = { top: 0, textStyle: { color: CHART_COLORS.axisText, fontSize: 11 }, itemHeight: 8 };

export const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

/** Toolbox: save the chart as PNG and view its data table (chart data export). */
export function chartToolbox(fileName: string) {
  return {
    right: 4,
    top: 0,
    itemSize: 13,
    feature: {
      dataView: { readOnly: true, title: "Data", lang: ["Chart data", "Close", "Refresh"] },
      saveAsImage: { title: "Save PNG", name: fileName, pixelRatio: 2 },
    },
  };
}
