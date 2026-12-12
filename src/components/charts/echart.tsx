"use client";

import { useEffect, useRef } from "react";
import { BarChart, CustomChart, LineChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, ToolboxComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";
import { cn } from "@/lib/utils";

echarts.use([BarChart, LineChart, CustomChart, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, ToolboxComponent, DataZoomComponent, CanvasRenderer]);

/**
 * Thin ECharts wrapper: creates the chart once, applies option updates, resizes with its container.
 * Animations are disabled project-wide (no unnecessary animation).
 */
export function EChart({
  option,
  className,
  ariaLabel,
  height,
  onClick,
}: {
  option: EChartsCoreOption;
  className?: string;
  ariaLabel: string;
  /** Fixed height in px; defaults to the className height (h-72). */
  height?: number;
  /** Click on a data item (series index, data index). */
  onClick?: (event: { seriesIndex: number; dataIndex: number }) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onClick);
  useEffect(() => {
    clickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    chart.on("click", (e) => clickRef.current?.({ seriesIndex: e.seriesIndex ?? 0, dataIndex: e.dataIndex ?? 0 }));
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption({ animation: false, ...option }, { notMerge: true });
    if (height) chartRef.current?.resize();
  }, [option, height]);

  return <div ref={containerRef} role="img" aria-label={ariaLabel} className={cn("h-72 w-full", className)} style={height ? { height } : undefined} />;
}
