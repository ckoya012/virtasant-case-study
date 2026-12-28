"use client";

import type { ECharts, EChartsCoreOption } from "echarts/core";
import { useEffect, useEffectEvent, useState } from "react";
import { escapeHtml, logoFor, logoHtml } from "@/lib/brands";
import { ChartSkeleton, chartKindOf, chartShapeOf } from "./skeletons";

/** The neutrals charts share with the page (the same values as the tokens in globals.css). */
export const INK = "#222222";
export const SURFACE = "#FFFFFF";
export const STONE = { text: "#6B6560", mark: "#B9B0A4", line: "#D6CFC6", grid: "#EEEAE4" } as const;
/** Everything past the named series: a neutral, so it never reads as one more group. */
export const OTHER = STONE.line;

/**
 * Series colours: ink first, so a single-series chart is calm, then the H&M red, then clothing
 * tones instead of a rainbow. The order is what keeps them apart for colour-blind readers: every
 * neighbour is at least 8 ΔE (OKLab) away under protanopia and deuteranopia.
 */
export const PALETTE = [
  INK,
  "#E50010", // red
  "#E0AD2F", // ochre
  "#2F659F", // denim
  "#DD8290", // blush
  "#76802F", // olive
  "#8A2346", // burgundy
  "#C98F4A", // camel
  "#008773", // bottle green
  "#6399DE", // sky
];

/** A provider keeps its colour in every chart, whatever its rank or the filters. */
export const CHANNEL_COLOR: Record<string, string> = {
  openai: INK,
  anthropic: "#E50010",
  bedrock: "#E0AD2F",
  gemini: "#2F659F",
  "azure-openai": "#DD8290",
  vertex: "#8A2346",
};
/** Model vendors, in the colour of the channel each one sells through. */
export const VENDOR_COLOR: Record<string, string> = {
  openai: INK,
  anthropic: "#E50010",
  amazon: "#E0AD2F",
  google: "#2F659F",
  meta: "#DD8290",
  mistral: "#8A2346",
  other: STONE.mark,
};
/** Magnitude (heatmaps): one hue, light to dark. */
export const RAMP = ["#FBEFEE", "#F3AFAB", "#E50010", "#8F0010"];
/** Marks that mean good, close or bad. Text uses the darker --good / --warn / --bad tokens. */
export const STATUS = {
  good: "#2E6B45",
  warn: "#D98E04",
  bad: "#E50010",
  neutral: STONE.mark,
  info: "#2F659F",
} as const;

const LEGEND = { font: 13, icon: 10, textGap: 5, gap: 18, row: 15, pad: 5 } as const;

/** The page's typeface: a canvas can't read CSS variables, so prepare() looks it up in the browser. */
let font = "sans-serif";

/** ECharts takes a second or more by default, and replays it each time a filter changes the chart. */
const MOTION = { animationDuration: 260, animationDurationUpdate: 200, animationEasing: "cubicOut" } as const;

function registerTheme(echarts: typeof import("./echarts")) {
  const label = { color: STONE.text, fontSize: 12, hideOverlap: true }; // labels that would collide are skipped
  echarts.registerTheme("helias", {
    color: PALETTE,
    backgroundColor: "transparent",
    textStyle: { fontFamily: font, color: INK },
    ...MOTION,
    grid: { left: 0, right: 0, top: 32, bottom: 0, containLabel: true },
    categoryAxis: {
      axisLine: { lineStyle: { color: STONE.line } },
      axisTick: { show: false },
      axisLabel: label,
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: label,
      splitNumber: 4,
      splitLine: { lineStyle: { color: STONE.grid } },
    },
    logAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: label,
      nameTextStyle: { color: STONE.text, fontSize: 12 },
      splitLine: { lineStyle: { color: STONE.grid } },
    },
    line: { symbol: "none", smooth: false, lineStyle: { width: 2 } },
    bar: { itemStyle: { borderColor: SURFACE, borderWidth: 1 } },
    // These two set their own pace unless told otherwise.
    pie: MOTION,
    treemap: { ...MOTION, animationEasingUpdate: "cubicOut" },
    legend: {
      left: 0,
      padding: [LEGEND.pad, 0],
      textStyle: { color: INK, fontSize: LEGEND.font },
      inactiveColor: STONE.line,
      icon: "roundRect",
      itemWidth: LEGEND.icon,
      itemHeight: LEGEND.icon,
      itemGap: LEGEND.gap,
      itemStyle: { borderWidth: 0 }, // without the white edge bars wear, which shrinks the swatch
    },
    dataZoom: {
      borderColor: "transparent",
      backgroundColor: "#F4F1EC",
      fillerColor: "rgba(34,34,34,0.08)",
      dataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: STONE.line, opacity: 0.6 } },
      selectedDataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: STONE.mark, opacity: 0.7 } },
      handleStyle: { color: SURFACE, borderColor: STONE.mark },
      moveHandleSize: 0,
      brushSelect: false,
      showDetail: false,
      emphasis: { handleStyle: { color: SURFACE, borderColor: INK } },
    },
    visualMap: {
      padding: 0,
      textStyle: { color: STONE.text, fontSize: 12 },
      handleStyle: { color: SURFACE, borderColor: STONE.mark, borderWidth: 1 },
      indicatorStyle: { color: SURFACE, borderColor: INK },
    },
    tooltip: {
      backgroundColor: SURFACE,
      borderWidth: 0,
      padding: [10, 14],
      textStyle: { color: INK, fontSize: 13, fontFamily: font },
      axisPointer: {
        lineStyle: { color: STONE.mark, type: "solid" },
        shadowStyle: { color: "rgba(34,34,34,0.04)" },
      },
      extraCssText: "border-radius:12px;box-shadow:var(--shadow-float);",
    },
  });
}

/**
 * Before the first chart: ECharts, and its theme with the page's typeface loaded. ECharts caches text
 * widths, so a chart drawn before the font arrives would keep the fallback's measurements. It gives
 * up waiting after 1.5 s, when the fallback is better than a skeleton.
 */
let ready: Promise<typeof import("./echarts")> | undefined;
function prepare() {
  ready ??= (async () => {
    // Most of the page's code, so its own script, asked for once the figures and tables are up: they
    // don't wait for it, and each chart's skeleton holds its place.
    const echarts = await import("./echarts");
    font = getComputedStyle(document.body).fontFamily;
    registerTheme(echarts);
    const loaded = document.fonts.load(`${LEGEND.font}px ${font}`).catch(() => {});
    await Promise.race([loaded, new Promise((done) => setTimeout(done, 1500))]);
    return echarts;
  })();
  return ready;
}

/**
 * Charts that mount together are drawn a frame apart, in page order: several in one frame would hold
 * up the page for as long as all of them take. In a background tab, which has no frames, a timer.
 */
let line: Promise<unknown> = Promise.resolve();
function turn(): Promise<unknown> {
  const mine = line;
  line = mine.then(
    () =>
      new Promise<void>((next) => {
        const go = () => setTimeout(next);
        if (document.hidden) go();
        else requestAnimationFrame(go);
      }),
  );
  return mine;
}

type Option = EChartsCoreOption;

let measurer: CanvasRenderingContext2D | null = null;
function textWidth(text: string): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * 7;
  measurer.font = `${LEGEND.font}px ${font}`;
  return measurer.measureText(text).width;
}

/** How many lines a horizontal legend of these names takes in `width` pixels (as ECharts wraps it). */
export function legendRows(names: string[], width: number, extra: readonly number[] = []): number {
  let rows = 1;
  let x = 0;
  for (const [i, n] of names.entries()) {
    const w = LEGEND.icon + LEGEND.textGap + textWidth(n) + (extra[i] ?? 0);
    if (x > 0 && x + w > width) {
      rows += 1;
      x = 0;
    }
    x += w + LEGEND.gap;
  }
  return rows;
}

type Series = {
  name?: string;
  type?: string;
  data?: unknown;
  top?: number | string;
  itemStyle?: Record<string, unknown>;
};
type Bar = { value: number; itemStyle?: Record<string, unknown> };

/**
 * Bars wear a one-pixel white edge, which parts the segments of a stack. On a bar too short to see
 * (a $0 day) only that edge would be left, as a white nick in the axis line, so those lose it. So do
 * all of them when there are so many that the edges would cover the bars (a year of days).
 */
export function withoutSlivers(option: Option, width: number): Option {
  const series = (Array.isArray(option.series) ? option.series : [option.series]) as Series[];
  const bars = series.filter((s) => s?.type === "bar" && Array.isArray(s.data));
  if (!bars.length) return option;
  const upright = (option.xAxis as { type?: string } | undefined)?.type === "category";
  if (upright && width / Math.max(...bars.map((s) => (s.data as unknown[]).length)) < 8)
    return {
      ...option,
      series: series.map((s) =>
        bars.includes(s) ? { ...s, itemStyle: { ...s.itemStyle, borderWidth: 0 } } : s,
      ),
    };
  const sizeOf = (d: unknown) => Math.abs(Number((d as Bar | null)?.value ?? d) || 0);
  const totals: number[] = [];
  for (const s of bars)
    (s.data as unknown[]).forEach((d, i) => {
      totals[i] = (totals[i] ?? 0) + sizeOf(d);
    });
  const visible = Math.max(...totals, 0) / 250; // about a pixel in the tallest chart
  const trim = (d: unknown) => {
    if (d === null || typeof d === "string" || sizeOf(d) > visible) return d;
    const bar: Bar = typeof d === "number" ? { value: d } : (d as Bar);
    return { ...bar, itemStyle: { ...bar.itemStyle, borderWidth: 0 } };
  };
  return {
    ...option,
    series: series.map((s) => (bars.includes(s) ? { ...s, data: (s.data as unknown[]).map(trim) } : s)),
  };
}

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
    ? (legend.data as (string | { name: string })[]).map((d) => (typeof d === "string" ? d : d.name))
    : pie
      ? series.flatMap((s) => ((s.data as { name: string }[] | undefined) ?? []).map((d) => d.name))
      : series.map((s) => s.name ?? "").filter(Boolean);
  const rows = legendRows(
    names.map(fmt),
    width,
    names.map((n) => (logoFor(n) ? LOGO_PX + LOGO_GAP : 0)),
  );
  const height = LEGEND.pad * 2 + rows * LEGEND.row + (rows - 1) * LEGEND.gap;
  // A named y axis writes its name above the plot: leave a line for it under the legend.
  const named = Boolean((option.yAxis as { name?: string } | undefined)?.name);
  const below = (Number(legend.top) || 0) + height + (named ? 34 : 14);
  const { type: _type, ...rest } = legend;
  const out: Option = { ...option, legend: { ...rest, type: "plain" } };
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

const LOGO_PX = 14;
const LOGO_GAP = 5;
type Formatter = (value: string, index?: number) => string;
type Rich = Record<string, Record<string, unknown>>;

/** A rich-text style key per logo file (ECharts allows letters, digits and underscores only). */
const logoKey = (src: string) => `logo_${src.replace(/^.*\/|\.svg$/g, "").replace(/\W/g, "_")}`;

/** Prefixes a formatter's output with the name's logo, and the rich styles those logos need. */
function withLogos(names: readonly string[], format?: Formatter, stacked = false) {
  const rich: Rich = {};
  for (const n of names) {
    const src = logoFor(n);
    if (src) rich[logoKey(src)] = { backgroundColor: { image: src }, width: LOGO_PX, height: LOGO_PX };
  }
  if (!Object.keys(rich).length) return null;
  const formatter: Formatter = (value, index) => {
    const text = format ? format(value, index) : value;
    const src = logoFor(value);
    if (!src) return text;
    // A label that wraps in a narrow column puts its logo on a line of its own.
    return stacked ? `{${logoKey(src)}|}\n${text}` : `{${logoKey(src)}|}{gap|}${text}`;
  };
  return { formatter, rich: { ...rich, gap: { width: LOGO_GAP } } };
}

/**
 * Provider and vendor logos before their names in every chart, with no change to the data: series
 * and category names stay plain, so colours, click filters and tooltips still key on them. Covers
 * legends and category axes; tooltips add theirs with `logoHtml`.
 */
export function branded(option: Option): Option {
  const out: Option = { ...option };
  const legend = option.legend as Record<string, unknown> | undefined;
  if (legend && !Array.isArray(legend)) {
    const series = (Array.isArray(option.series) ? option.series : [option.series]) as Series[];
    const names = [
      ...series.map((s) => s?.name ?? ""),
      ...series.flatMap((s) =>
        (Array.isArray(s?.data) ? (s.data as { name?: string }[]) : []).map((d) => d?.name ?? ""),
      ),
    ];
    const logos = withLogos(names, legend.formatter as Formatter | undefined);
    if (logos) {
      const textStyle = (legend.textStyle as Record<string, unknown> | undefined) ?? {};
      out.legend = {
        ...legend,
        formatter: logos.formatter,
        textStyle: { ...textStyle, rich: { ...(textStyle.rich as Rich | undefined), ...logos.rich } },
      };
    }
  }
  // The default axis tooltip, as ECharts draws it, with logos before the series names.
  const tip = option.tooltip as Record<string, unknown> | undefined;
  const seriesList = (Array.isArray(option.series) ? option.series : [option.series]) as (Series & {
    tooltip?: unknown;
  })[];
  if (
    tip &&
    !Array.isArray(tip) &&
    tip.trigger === "axis" &&
    !tip.formatter &&
    seriesList.some((s) => s?.name && logoFor(s.name)) &&
    !seriesList.some((s) => s?.tooltip)
  ) {
    const fmt = (tip.valueFormatter as ((v: number) => string) | undefined) ?? ((v: number) => String(v));
    type P = { seriesName?: string; marker?: string; value?: unknown; axisValueLabel?: string };
    const pointValue = (p: P) => (Array.isArray(p.value) ? p.value.at(-1) : p.value);
    out.tooltip = {
      ...tip,
      formatter: (params: P | P[]) => {
        const list = (Array.isArray(params) ? params : [params]).filter((p) => {
          const v = pointValue(p);
          return v !== null && v !== undefined && v !== "-";
        });
        if (tip.order === "valueDesc") list.sort((a, b) => Number(pointValue(b)) - Number(pointValue(a)));
        const rows = list.map(
          (p) =>
            `<div style="display:flex;justify-content:space-between;gap:20px;line-height:22px"><span>${p.marker ?? ""}${logoHtml(p.seriesName ?? "")}${escapeHtml(p.seriesName ?? "")}</span><b>${escapeHtml(fmt(Number(pointValue(p))))}</b></div>`,
        );
        const head = (Array.isArray(params) ? params[0] : params)?.axisValueLabel ?? "";
        return `<div style="line-height:22px">${escapeHtml(head)}</div>${rows.join("")}`;
      },
    };
  }
  for (const key of ["xAxis", "yAxis"] as const) {
    const axes = option[key] as Record<string, unknown> | Record<string, unknown>[] | undefined;
    if (!axes) continue;
    const brandAxis = (axis: Record<string, unknown>) => {
      if (axis.type !== "category" || !Array.isArray(axis.data)) return axis;
      const label = (axis.axisLabel as Record<string, unknown> | undefined) ?? {};
      if (typeof label.formatter === "string") return axis;
      const logos = withLogos(
        (axis.data as unknown[]).map(String),
        label.formatter as Formatter | undefined,
        label.overflow === "break",
      );
      if (!logos) return axis;
      return {
        ...axis,
        axisLabel: {
          ...label,
          formatter: logos.formatter,
          rich: { ...(label.rich as Rich | undefined), ...logos.rich },
        },
      };
    };
    out[key] = Array.isArray(axes) ? axes.map(brandAxis) : brandAxis(axes);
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
  const [chart, setChart] = useState<ECharts | null>(null);
  const [width, setWidth] = useState(0);
  const [painted, setPainted] = useState(false);
  const click = useEffectEvent((p: ClickParams) => onClick?.(p));
  useEffect(() => {
    if (!node) return;
    let mounted = true;
    let instance: ECharts | undefined;
    // Resizes the canvas, and re-lays out when the width changes (the legend may wrap differently).
    const resize = new ResizeObserver(([entry]) => {
      instance?.resize();
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    Promise.all([prepare(), turn()]).then(([echarts]) => {
      if (!mounted) return;
      const created = echarts.init(node, "helias", { renderer: "canvas" });
      instance = created;
      resize.observe(node);
      created.on("click", (p) => click(p as ClickParams));
      // The first frame drawn: the chart's skeleton can go.
      const first = () => {
        setPainted(true);
        created.off("rendered", first);
      };
      created.on("rendered", first);
      setChart(created);
    });
    return () => {
      mounted = false;
      resize.disconnect();
      instance?.dispose();
      setChart(null);
      setPainted(false);
    };
  }, [node]);
  useEffect(() => {
    // Wait for the width: a first draw laid out without it leaves lines at that layout's heights.
    if (!chart || !width) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shown = branded(laidOut(withoutSlivers(option, width), width));
    chart.setOption(still ? { ...shown, animation: false } : shown, { notMerge: true, lazyUpdate: true });
  }, [chart, option, width]);
  return { ref: setNode, painted };
}

export function EChart({
  option,
  height = 300,
  minWidth,
  label,
  onClick,
}: {
  option: Option;
  height?: number;
  /** The least width its labels need: on a narrower screen the chart scrolls sideways, as the tables do. */
  minWidth?: number;
  /** What the chart shows, for screen readers. */
  label: string;
  onClick?: (p: ClickParams) => void;
}) {
  const { ref, painted } = useEChart(option, onClick);
  const chart = (
    <div className="relative" style={{ height, minWidth }}>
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
  if (!minWidth) return chart;
  return (
    <div
      className="scroll-cue overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
      tabIndex={0}
    >
      {chart}
    </div>
  );
}
