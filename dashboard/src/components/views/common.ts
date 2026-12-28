import { logoHtml, vendorLabel } from "@/lib/brands"
import { group } from "@/lib/cube"
import { bucket, buckets, type ChartKind, type Filters, type Grain } from "@/lib/filters"
import { bucketLabel, bucketTick, CHANNEL, channelLabel, num, usd, usdTick } from "@/lib/format"
import type { Dimension, MonthlyRow, SpendRow, UnitRow, UsageRow } from "@/lib/types"
import { CHANNEL_COLOR, INK, OTHER, PALETTE, SURFACE, VENDOR_COLOR } from "../echart"

/** Names that always wear the same colour: channels (by their label) and model vendors. */
const FIXED: Record<string, string> = {
  ...VENDOR_COLOR,
  ...Object.fromEntries(Object.entries(VENDOR_COLOR).map(([v, color]) => [vendorLabel(v), color])),
  ...Object.fromEntries(
    Object.entries(CHANNEL_COLOR).map(([c, color]) => [CHANNEL[c] ?? c, color]),
  ),
}

/** A category axis of time buckets: full dates in the tooltip, short ones on the axis. */
export const timeAxis = (x: readonly string[], grain: Grain) => ({
  type: "category",
  data: x.map((d) => bucketLabel(d, grain)),
  axisLabel: { formatter: bucketTick },
})

/** Channels whose bill has no token split: their tokens come from the usage API. */
export const NO_TOKEN_BILL = new Set(["anthropic"])

export const dimLabel = (dim: Dimension, row: SpendRow | MonthlyRow): string => {
  if (dim === "app") return row.appName
  if (dim === "channel") return channelLabel(row.channel)
  if (dim === "vendor") return vendorLabel(row.vendor)
  return String((row as unknown as Record<string, unknown>)[dim] ?? "")
}

/** The stored value of a dimension on a row (what a filter matches), as opposed to its label. */
export const dimValue = (dim: Dimension, row: SpendRow | MonthlyRow): string =>
  String((row as unknown as Record<string, unknown>)[dim] ?? "")

/** Tokens for a slice: billed tokens, or usage-API tokens where the bill has none. */
export function tokensOf(spend: readonly SpendRow[], usage: readonly UsageRow[]): number {
  let t = 0
  for (const r of spend) if (!NO_TOKEN_BILL.has(r.channel)) t += r.tokens
  for (const r of usage)
    if (NO_TOKEN_BILL.has(r.channel)) t += r.input + r.cached + r.cacheWrite + r.output
  return t
}

/** Stacked series of a measure by a key over time buckets (top N + Other). */
export function series<T extends { d: string }>(
  rows: readonly T[],
  win: [string, string],
  grain: Grain,
  key: (r: T) => string,
  measure: (r: T) => number,
  top = 8,
) {
  const totals = new Map<string, number>()
  for (const r of rows) totals.set(key(r), (totals.get(key(r)) ?? 0) + measure(r))
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  const keep = new Set(sorted.slice(0, top))
  const names = sorted.length > top ? [...sorted.slice(0, top), "Other"] : sorted
  const x = buckets(win, grain)
  const index = new Map(x.map((b, i) => [b, i]))
  const data = new Map(names.map((n) => [n, new Array<number>(x.length).fill(0)]))
  for (const r of rows) {
    const name = keep.has(key(r)) ? key(r) : "Other"
    const i = index.get(bucket(r.d, grain))
    const s = data.get(name)
    if (i !== undefined && s) s[i] = (s[i] ?? 0) + measure(r)
  }
  return { x, names, data, grain }
}

/** Ink or white, whichever reads better on a fill (WCAG relative luminance). */
export function textOn(fill: string): string {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(fill.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? INK : SURFACE
}

export function stackedOption(
  s: ReturnType<typeof series>,
  fmt: (v: number) => string = usd,
  kind: ChartKind = "bar",
  colors: Record<string, string> = {},
) {
  const color = (name: string, i: number) =>
    colors[name] ?? FIXED[name] ?? (name === "Other" ? OTHER : PALETTE[i % PALETTE.length])
  if (kind === "pie") {
    const totals = s.names.map((name) => (s.data.get(name) ?? []).reduce((a, v) => a + v, 0))
    const all = totals.reduce((a, v) => a + v, 0) || 1
    const share = new Map(s.names.map((n, i) => [n, (totals[i] ?? 0) / all]))
    return {
      tooltip: {
        trigger: "item",
        formatter: (p: { name: string; value: number }) =>
          `${logoHtml(p.name)}${p.name}<br/><b>${fmt(p.value)}</b> · ${((p.value / all) * 100).toFixed(1)}%`,
      },
      // Names and shares in the legend (it wraps to fit); percentages inside slices big enough to
      // hold them. No outside labels: in a narrow card they would be cut off.
      legend: {
        top: 0,
        formatter: (n: string) => `${n}  ${((share.get(n) ?? 0) * 100).toFixed(1)}%`,
      },
      series: [
        {
          type: "pie",
          radius: ["40%", "78%"],
          itemStyle: { borderColor: SURFACE, borderWidth: 2 },
          label: {
            position: "inside",
            formatter: (p: { percent: number }) =>
              p.percent >= 6 ? `${Math.round(p.percent)}%` : "",
            fontSize: 12,
            fontWeight: 600,
          },
          data: s.names.map((name, i) => {
            const fill = color(name, i) as string
            return {
              name,
              value: totals[i],
              itemStyle: { color: fill },
              label: { color: textOn(fill) },
            }
          }),
        },
      ],
    }
  }
  // Share: each bucket's series as a percentage of that bucket's total.
  const bucketTotals = s.x.map((_, j) => s.names.reduce((a, n) => a + (s.data.get(n)?.[j] ?? 0), 0))
  const shown = (name: string) =>
    kind === "share"
      ? (s.data.get(name) ?? []).map((v, j) =>
          bucketTotals[j] ? (v / (bucketTotals[j] ?? 1)) * 100 : 0,
        )
      : s.data.get(name)
  const axisFmt =
    kind === "share" ? (v: number) => `${Math.round(v)}%` : fmt === usd ? usdTick : fmt
  const filled = kind === "area" || kind === "share"
  const slider = s.x.length > 45
  return {
    tooltip: {
      trigger: "axis",
      order: "valueDesc",
      valueFormatter: (v: number) => (kind === "share" ? `${v.toFixed(1)}%` : fmt(v)),
    },
    legend: { top: 0, type: "scroll" },
    // Long ranges get a zoom slider under the axis; a month of days fits without one.
    grid: {
      left: 0,
      right: kind === "bar" ? 0 : 4,
      top: 32,
      bottom: slider ? 40 : 0,
      containLabel: true,
    },
    dataZoom: [
      ...(s.x.length > 20 ? [{ type: "inside" }] : []),
      ...(slider ? [{ type: "slider", height: 18, bottom: 4, left: 8, right: 8 }] : []),
    ],
    xAxis: { ...timeAxis(s.x, s.grain), boundaryGap: kind === "bar" },
    yAxis: {
      type: "value",
      max: kind === "share" ? 100 : undefined,
      interval: kind === "share" ? 25 : undefined,
      axisLabel: { formatter: axisFmt },
    },
    series: s.names.map((name, i) => ({
      name,
      type: kind === "bar" ? "bar" : "line",
      stack: kind === "line" ? undefined : "total",
      barMaxWidth: 26,
      symbol: "none",
      lineStyle: { width: filled ? 1 : 2 },
      areaStyle: filled ? { opacity: 0.9 } : undefined,
      emphasis: { focus: "series" },
      color: color(name, i),
      data: shown(name),
    })),
  }
}

/** Month over month from gold.spend_monthly, aggregated over a slice. Exact:
 *  prev + volume + mix + price + new + stopped + other = current. */
export function decomposition(rows: readonly MonthlyRow[]) {
  let s0 = 0,
    s1 = 0,
    rowVolume = 0,
    price = 0,
    fresh = 0,
    stopped = 0,
    other = 0,
    t0 = 0,
    t1 = 0,
    base0 = 0
  for (const r of rows) {
    s0 += r.prevUsd
    s1 += r.usd
    rowVolume += r.volume
    price += r.price
    fresh += r.fresh
    stopped += r.stopped
    other += r.other
    if (r.status === "continuing" && r.prevTokens > 0 && r.tokens > 0) {
      t0 += r.prevTokens
      t1 += r.tokens
      base0 += r.prevUsd
    }
  }
  const p0 = t0 > 0 ? base0 / t0 : 0
  const volume = (t1 - t0) * p0 // more or fewer tokens at the blended old price
  const mix = rowVolume - volume // the same work shifted between cheaper and pricier models
  return { s0, s1, volume, mix, price, fresh, stopped, other, t0, t1 }
}

export function verdict(d: ReturnType<typeof decomposition>): string {
  const change = d.s1 - d.s0
  if (!d.s0 && !d.s1) return "No spend in either month."
  if (!d.s0) return `All ${usd(d.s1)} is new this month: nothing to compare with.`
  const parts: [string, number][] = [
    ["usage volume", d.volume],
    ["model mix", d.mix],
    ["price per token", d.price],
    ["new work", d.fresh],
    ["work that stopped", d.stopped],
  ]
  const main = parts.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a))
  const pctChange = change / d.s0
  return `Spend ${change >= 0 ? "rose" : "fell"} ${(Math.abs(pctChange) * 100).toFixed(1)}% (${usd(change)}), mostly from ${main[0]} (${usd(main[1])}).`
}

/** Price per million tokens per model x channel over a slice of unit rows. */
export function prices(unit: readonly UnitRow[], list = false) {
  const g = group(unit, (r) => `${r.model}|${r.channel}|${r.vendor}|${r.family}`, {
    usd: (r) => (list ? r.listUsd : r.usd),
    tokens: (r) => r.tokens,
  })
  return [...g.entries()]
    .map(([k, v]) => {
      const [model = "", channel = "", vendor = "", family = ""] = k.split("|")
      return {
        model,
        channel,
        vendor,
        family,
        usd: v.usd,
        tokens: v.tokens,
        perM: v.tokens ? (v.usd / v.tokens) * 1e6 : null,
      }
    })
    .filter((p) => p.tokens > 0 && p.perM !== null)
}

/** Savings if each model's tokens had cost the cheapest channel's price. */
export function savings(priced: ReturnType<typeof prices>) {
  const models = [...new Set(priced.map((p) => p.model))]
  return models
    .map((m) => {
      const cs = priced.filter((p) => p.model === m)
      if (cs.length < 2) return null
      const best = cs.reduce((a, b) => ((a.perM ?? Infinity) <= (b.perM ?? Infinity) ? a : b))
      const worst = cs.reduce((a, b) => ((a.perM ?? 0) >= (b.perM ?? 0) ? a : b))
      const save = cs.reduce((s, c) => s + (c.tokens * ((c.perM ?? 0) - (best.perM ?? 0))) / 1e6, 0)
      const spent = cs.reduce((s, c) => s + c.usd, 0)
      return {
        model: m,
        best,
        worst,
        save,
        spent,
        premium: best.perM && worst.perM ? worst.perM / best.perM - 1 : 0,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.save - a.save)
}

export const GROUPS: Dimension[] = [
  "channel",
  "department",
  "team",
  "costCenter",
  "app",
  "vendor",
  "family",
  "model",
  "channelType",
  "env",
  "attribution",
]

/** The month to analyse in month-based views: the window's last month, or ?month=. */
export function pickMonth(filters: Filters, months: string[], latest: string): string {
  const wanted = filters.month ?? `${latest.slice(0, 7)}-01`
  return months.includes(wanted) ? wanted : (months.at(-1) ?? wanted)
}

export const fmtTokens = (v: number) => num(v)
