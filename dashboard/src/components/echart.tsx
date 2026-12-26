"use client";

import { BarChart, HeatmapChart, LineChart, PieChart, ScatterChart, TreemapChart } from "echarts/charts";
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
import { ChartSkeleton, chartKindOf, chartShapeOf } from "./skeletons";

echarts.use([
  BarChart,
  HeatmapChart,
  LineChart,
  PieChart,
  ScatterChart,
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
const AXIS = { color: "#6E6E73", fontSize: 11, fontFamily: FONT, hideOverlap: true }; // labels that would collide are skipped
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

const LEGEND = { font: 12, icon: 8, textGap: 5, gap: 14, row: 14, pad: 5 } as const;
let measurer: CanvasRenderingContext2D | null = null;
function textWidth(text: string): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * 7;
  measurer.font = `${LEGEND.font}px ${FONT}`;
  return measurer.measureText(text).width;
}

/** How many lines a horizontal legend of these names takes in `width` pixels (as ECharts wraps it). */
export function legendRows(names: string[], width: number): number {
  const room = width - 2 * LEGEND.pad;
  let rows = 1;
  let x = 0;
  for (const n of names) {
    const w = LEGEND.icon + LEGEND.textGap + textWidth(n);
    if (x > 0 && x + w > room) {
      rows += 1;
      x = 0;
    }
    x += w + LEGEND.gap;
  }
  return rows;
}

type Series = { name?: string; type?: string; data?: unknown; top?: number | string };
/**
 * Layout every chart follows, so nothing overlaps at any width: a top legend wraps onto as many
 * lines as its names need (never clipped or paged), and the plot starts below it. The grid's
 * `top`, or a pie's box, is moved down by the legend's measured height.
 */
export function laidOut(option: Option, width: number): Option {
  const legend = option.legend as Record<string, unknown> | undefined;
  if (!legend || Array.isArray(legend) || legend.orient === "vertical" || !width) return option;
  const series = (Array.isArray(option.series) ? option.series : [option.series]) as Series[];
  const pie = series.length > 0 && series.every((s) => s?.type === "pie");
  const fmt =
    typeof legend.formatter === "function" ? (legend.formatter as (n: string) => string) : (n: string) => n;
  const names = Array.isArray(legend.data)
    ? (legend.data as string[])
    : pie
      ? series.flatMap((s) => ((s.data as { name: string }[] | undefined) ?? []).map((d) => d.name))
      : series.map((s) => s.name ?? "").filter(Boolean);
  const rows = legendRows(names.map(fmt), width);
  const height = LEGEND.pad * 2 + rows * LEGEND.row + (rows - 1) * (LEGEND.gap - 4);
  const below = (Number(legend.top) || 0) + height + 10;
  const { type: _type, ...rest } = legend;
  const out: Option = { ...option, legend: { ...rest, type: "plain", itemGap: LEGEND.gap } };
  if (pie) {
    // A pie's layout box starts below the legend; its center and radius are relative to the box.
    out.series = series.map(({ center: _center, ...s }: Series & { center?: unknown }) => ({
      ...s,
      top: below,
    }));
  } else if (option.grid && !Array.isArray(option.grid)) {
    const grid = option.grid as Record<string, unknown>;
    out.grid = { ...grid, top: Math.max(Number(grid.top) || 0, below) };
  }
  return out;
}

export type ClickParams = {
  name?: string;
  seriesName?: string;
  data?: unknown;
  value?: unknown;
  dataIndex?: number;
  /** Treemap: the clicked node's ancestors, root first, ending with the node. */
  treePathInfo?: { name: string }[];
};

/** One chart bound to a DOM node: created on mount, resized with its box, updated per option,
 *  disposed on unmount. The app's only effects live here. */
function useEChart(option: Option, onClick?: (p: ClickParams) => void) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [chart, setChart] = useState<echarts.ECharts | null>(null);
  const [width, setWidth] = useState(0);
  const [painted, setPainted] = useState(false);
  const click = useEffectEvent((p: ClickParams) => onClick?.(p));
  useEffect(() => {
    if (!node) return;
    const instance = echarts.init(node, "helias", { renderer: "canvas" });
    // Resizes the canvas, and re-lays out when the width changes (the legend may wrap differently).
    const resize = new ResizeObserver(([entry]) => {
      instance.resize();
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    resize.observe(node);
    instance.on("click", (p) => click(p as ClickParams));
    // The first frame drawn: the chart's skeleton can go.
    const first = () => {
      setPainted(true);
      instance.off("rendered", first);
    };
    instance.on("rendered", first);
    setChart(instance);
    return () => {
      resize.disconnect();
      instance.dispose();
      setChart(null);
      setPainted(false);
    };
  }, [node]);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shown = laidOut(option, width);
    chart?.setOption(still ? { ...shown, animation: false } : shown, { notMerge: true, lazyUpdate: true });
  }, [chart, option, width]);
  return { ref: setNode, painted };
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
  const { ref, painted } = useEChart(option, onClick);
  return (
    <div className="relative" style={{ height }}>
      <div
        ref={ref}
        role="img"
        aria-label={label}
        className={onClick ? "cursor-pointer" : ""}
        style={{ height, width: "100%" }}
      />
      {/* Until the first frame: a skeleton in this chart's own shape, not a blank box. */}
      {!painted && (
        // A solid backing that doesn't pulse (only the shapes do), so a half-drawn chart never shows through.
        <div className="pointer-events-none absolute inset-0 bg-card">
          <ChartSkeleton
            kind={chartKindOf(option as Record<string, unknown>)}
            height={height}
            legend={Boolean(option.legend)}
            shape={chartShapeOf(option as Record<string, unknown>)}
          />
        </div>
      )}
    </div>
  );
}
