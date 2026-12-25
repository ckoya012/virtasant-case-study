"use client";

import {
  BarChart,
  HeatmapChart,
  LineChart,
  PieChart,
  ScatterChart,
  SunburstChart,
  TreemapChart,
} from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useEffectEvent, useState } from "react";

echarts.use([
  BarChart,
  HeatmapChart,
  LineChart,
  PieChart,
  ScatterChart,
  SunburstChart,
  TreemapChart,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

/**
 * Apple's system colours, in an order that keeps neighbours apart: blue (the accent) first, so a
 * single-series chart is the accent; no violet or indigo. Darkened a step where they sit on white.
 */
export const PALETTE = [
  "#0071E3", // blue
  "#FF9500", // orange
  "#30B0C7", // teal
  "#34C759", // green
  "#FF2D55", // pink
  "#FFCC00", // yellow
  "#A2845E", // brown
  "#8E8E93", // grey
  "#32ADE6", // cyan
  "#FF3B30", // red
];
export const VENDOR_COLOR: Record<string, string> = {
  openai: "#10A37F",
  anthropic: "#D97757",
  google: "#4285F4",
  amazon: "#FF9900",
  meta: "#7B61FF",
  mistral: "#F25C05",
  other: "#8E8E93",
};
export const STATUS = {
  // Same values as the --good / --warn / --bad tokens in globals.css.
  good: "#1E7B35",
  warn: "#B25000",
  bad: "#D70015",
  neutral: "#8E8E93",
  info: "#0071E3",
} as const;

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif';
const AXIS = { color: "#6E6E73", fontSize: 11, fontFamily: FONT };
echarts.registerTheme("helias", {
  color: PALETTE,
  backgroundColor: "transparent",
  textStyle: { fontFamily: FONT, color: "#1D1D1F" },
  grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
  categoryAxis: {
    axisLine: { lineStyle: { color: "#D2D2D7" } },
    axisTick: { show: false },
    axisLabel: AXIS,
    splitLine: { show: false },
  },
  valueAxis: {
    axisLine: { show: false },
    axisLabel: AXIS,
    splitNumber: 4,
    splitLine: { lineStyle: { color: "#EDEDF0" } },
  },
  logAxis: {
    axisLine: { show: false },
    axisLabel: AXIS,
    splitLine: { lineStyle: { color: "#EDEDF0" } },
  },
  line: { symbol: "none", smooth: false, lineStyle: { width: 2 } },
  bar: { itemStyle: { borderColor: "#FFFFFF", borderWidth: 0.5 } },
  legend: {
    textStyle: { color: "#3A3A3C", fontSize: 12, fontFamily: FONT },
    icon: "circle",
    itemWidth: 8,
    itemHeight: 8,
    itemGap: 14,
  },
  tooltip: {
    backgroundColor: "rgba(255,255,255,0.88)",
    borderWidth: 0,
    padding: [8, 12],
    textStyle: { color: "#1D1D1F", fontSize: 12, fontFamily: FONT },
    extraCssText:
      "border-radius:10px;box-shadow:0 0 0 0.5px rgba(0,0,0,.08),0 4px 16px rgba(0,0,0,.07);-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);",
  },
});

type Option = echarts.EChartsCoreOption;
export type ClickParams = {
  name?: string;
  seriesName?: string;
  data?: unknown;
  value?: unknown;
  dataIndex?: number;
};

/** One chart bound to a DOM node: created on mount, resized with its box, updated per option,
 *  disposed on unmount. The app's only effects live here. */
function useEChart(option: Option, onClick?: (p: ClickParams) => void) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [chart, setChart] = useState<echarts.ECharts | null>(null);
  const click = useEffectEvent((p: ClickParams) => onClick?.(p));
  useEffect(() => {
    if (!node) return;
    const instance = echarts.init(node, "helias", { renderer: "canvas" });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(node);
    instance.on("click", (p) => click(p as ClickParams));
    setChart(instance);
    return () => {
      resize.disconnect();
      instance.dispose();
      setChart(null);
    };
  }, [node]);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    chart?.setOption(still ? { ...option, animation: false } : option, { notMerge: true, lazyUpdate: true });
  }, [chart, option]);
  return setNode;
}

export function EChart({
  option,
  height = 300,
  label,
  onClick,
}: {
  option: Option;
  height?: number;
  /** What the chart shows, for screen readers. */
  label: string;
  onClick?: (p: ClickParams) => void;
}) {
  const ref = useEChart(option, onClick);
  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      className={onClick ? "cursor-pointer" : ""}
      style={{ height, width: "100%" }}
    />
  );
}
