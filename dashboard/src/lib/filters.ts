import { DIMENSIONS, type Dimension } from "./types";

/**
 * Every bit of dashboard state lives in the URL (shareable, bookmarkable, back button works)
 * and is derived from it on each render; nothing mirrors it in component state.
 *   ?view=drivers&range=90d&grain=week&compare=prev&attr=current&team=storefront,fpa
 */
export const VIEWS = {
  overview: "Overview",
  breakdown: "Spend breakdown",
  usage: "Usage",
  drivers: "Spend drivers",
  patterns: "Spend patterns",
  channels: "Channels & price",
  budgets: "Budgets",
  waste: "Waste",
  attribution: "Attribution",
  trust: "Trust",
  explore: "Explore",
  ask: "Ask the data",
} as const;
export type View = keyof typeof VIEWS;

/**
 * Views where Day / Week / Month changes nothing: their charts are monthly by design (Spend
 * breakdown, Spend drivers, Budgets, Explore) or have no timeline (Channels & price). The filter
 * bar hides the grain there.
 */
export const NO_GRAIN: readonly View[] = ["breakdown", "drivers", "budgets", "explore", "channels"];

export const RANGES = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  mtd: "Month to date",
  lm: "Last month",
  qtd: "Quarter to date",
  ytd: "Year to date",
  "12m": "Last 12 months",
  "24m": "Last 24 months",
  all: "All time",
} as const;
export type Range = keyof typeof RANGES;
export const GRAINS = { day: "Daily", week: "Weekly", month: "Monthly" } as const;
export type Grain = keyof typeof GRAINS;
export const COMPARES = { prev: "Previous period", yoy: "Same period last year" } as const;
export type Compare = keyof typeof COMPARES;
export type Attr = "asof" | "current";

/** How a time series is drawn; each chart's choice is its own URL parameter (chart-<card id>). */
export const CHART_KINDS = {
  bar: "Stacked bars",
  line: "Lines",
  area: "Stacked area",
  share: "Share of total (100%)",
  pie: "Donut (period total)",
} as const;
export type ChartKind = keyof typeof CHART_KINDS;
/** The one word beside a chart kind's icon. */
export const CHART_WORD: Record<ChartKind, string> = {
  bar: "Bars",
  line: "Lines",
  area: "Area",
  share: "Share",
  pie: "Donut",
};

/** Spend patterns heatmap: rows, columns and measure. */
export const HEAT_COLS = { weekday: "Day of week", monthday: "Day of month", month: "Month" } as const;
export type HeatCol = keyof typeof HEAT_COLS;
export const HEAT_ROWS = { week: "Calendar week", month: "Month", ...DIMENSIONS } as const;
export type HeatRow = keyof typeof HEAT_ROWS;
export const HEAT_METRICS = { usd: "Spend", tokens: "Tokens", requests: "Requests" } as const;
export type HeatMetric = keyof typeof HEAT_METRICS;

export interface Filters {
  view: View;
  range: Range;
  grain: Grain;
  compare: Compare;
  attr: Attr;
  group: Dimension;
  /** Month-based views (drivers, budgets): ISO first-of-month, or null for the latest. */
  month: string | null;
  dims: Partial<Record<Dimension, string[]>>;
  /** Chart kind per card id (?chart-ov-trend=line); absent means the card's default. */
  charts: Partial<Record<string, ChartKind>>;
  heat: { row: HeatRow; col: HeatCol; metric: HeatMetric };
}

const pick = <T extends object>(o: T, v: string | null, fallback: keyof T): keyof T =>
  v !== null && v in o ? (v as keyof T) : fallback;

export function readFilters(p: URLSearchParams): Filters {
  const dims: Filters["dims"] = {};
  for (const d of Object.keys(DIMENSIONS) as Dimension[]) {
    const v = p.get(d);
    if (v) dims[d] = v.split(",").filter(Boolean);
  }
  const charts: Filters["charts"] = {};
  for (const [k, v] of p.entries()) {
    if (k.startsWith("chart-") && v in CHART_KINDS) charts[k.slice(6)] = v as ChartKind;
  }
  const row = pick(HEAT_ROWS, p.get("hrow"), "week");
  // Calendar rows already are a month or a week: their columns are days.
  const col = pick(HEAT_COLS, p.get("hcol"), "weekday");
  return {
    charts,
    heat: {
      row,
      col: col === "month" && (row === "week" || row === "month") ? "weekday" : col,
      metric: pick(HEAT_METRICS, p.get("hmetric"), "usd"),
    },
    view: pick(VIEWS, p.get("view"), "overview"),
    range: pick(RANGES, p.get("range"), "30d"),
    grain: pick(GRAINS, p.get("grain"), "day"),
    compare: pick(COMPARES, p.get("compare"), "prev"),
    attr: p.get("attr") === "current" ? "current" : "asof",
    group: pick(DIMENSIONS, p.get("group"), "channel"),
    month: /^\d{4}-\d{2}-01$/.test(p.get("month") ?? "") ? p.get("month") : null,
    dims,
  };
}

const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(t(d) + n * DAY);
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

/** [start, end] inclusive for a range, relative to the newest data (not the clock). */
export function window(range: Range, latest: string, earliest: string): [string, string] {
  const end = t(latest);
  const y = latest.slice(0, 4);
  switch (range) {
    case "7d":
      return [iso(end - 6 * DAY), latest];
    case "30d":
      return [iso(end - 29 * DAY), latest];
    case "90d":
      return [iso(end - 89 * DAY), latest];
    case "mtd":
      return [monthStart(latest), latest];
    case "lm": {
      const last = iso(t(monthStart(latest)) - DAY);
      return [monthStart(last), last];
    }
    case "qtd": {
      const q = Math.floor((Number(latest.slice(5, 7)) - 1) / 3) * 3 + 1;
      return [`${y}-${String(q).padStart(2, "0")}-01`, latest];
    }
    case "ytd":
      return [`${y}-01-01`, latest];
    case "12m":
      return [monthsBack(latest, 11), latest];
    case "24m":
      return [monthsBack(latest, 23), latest];
    case "all":
      return [earliest, latest];
  }
}

/** The first of the month `n` months before `d`'s month: whole calendar months in a range. */
function monthsBack(d: string, n: number): string {
  const x = new Date(`${monthStart(d)}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() - n);
  return iso(x.getTime());
}

/** The comparison window: the same length just before, or the same dates a year earlier. */
export function comparison([s, e]: [string, string], compare: Compare): [string, string] {
  if (compare === "yoy") {
    const back = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
    return [back(s), back(e)];
  }
  const len = t(e) - t(s);
  return [iso(t(s) - len - DAY), iso(t(s) - DAY)];
}

export function days([s, e]: [string, string]): string[] {
  const out: string[] = [];
  for (let x = t(s); x <= t(e); x += DAY) out.push(iso(x));
  return out;
}

/** A date's bucket at a grain: the day, the Monday of its week, or its month. */
const WEEK_OF = new Map<string, string>(); // a few hundred distinct days; called once per row
export function bucket(d: string, grain: Grain): string {
  if (grain === "day") return d;
  if (grain === "month") return monthStart(d);
  let w = WEEK_OF.get(d);
  if (w === undefined) {
    const ms = t(d);
    const dow = (new Date(ms).getUTCDay() + 6) % 7;
    w = iso(ms - dow * DAY);
    WEEK_OF.set(d, w);
  }
  return w;
}

export function buckets(win: [string, string], grain: Grain): string[] {
  return [...new Set(days(win).map((d) => bucket(d, grain)))];
}
