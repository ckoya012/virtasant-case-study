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

/** Tableau 10: categorical, colour-blind friendly. */
export const PALETTE = [
  "#4E79A7",
  "#F28E2B",
  "#E15759",
  "#76B7B2",
  "#59A14F",
  "#EDC948",
  "#B07AA1",
  "#FF9DA7",
  "#9C755F",
  "#BAB0AC",
];
export const VENDOR_COLOR: Record<string, string> = {
  openai: "#10A37F",
  anthropic: "#D97757",
  google: "#4285F4",
  amazon: "#FF9900",
  meta: "#7B61FF",
  mistral: "#F25C05",
  other: "#94A3B8",
};
export const STATUS = {
  good: "#2E7D32",
  warn: "#B26A00",
  bad: "#C62828",
  neutral: "#64748B",
  info: "#4E79A7",
} as const;

echarts.registerTheme("helias", {
  color: PALETTE,
  backgroundColor: "transparent",
  textStyle: { fontFamily: "var(--font-geist-sans), system-ui, sans-serif", color: "#334155" },
  grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
  categoryAxis: {
    axisLine: { lineStyle: { color: "#CBD5E1" } },
    axisTick: { show: false },
    axisLabel: { color: "#64748B", fontSize: 11 },
    splitLine: { show: false },
  },
  valueAxis: {
    axisLine: { show: false },
    axisLabel: { color: "#64748B", fontSize: 11 },
    splitLine: { lineStyle: { color: "#EEF2F6" } },
  },
  logAxis: {
    axisLine: { show: false },
    axisLabel: { color: "#64748B", fontSize: 11 },
    splitLine: { lineStyle: { color: "#EEF2F6" } },
  },
  legend: { textStyle: { color: "#475569", fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 10 },
  tooltip: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: "#0F172A", fontSize: 12 },
    extraCssText: "border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.12);",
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
