"use client"

import { vendorLabel } from "@/lib/brands"
import { slice } from "@/lib/cube"
import {
  bucket,
  days,
  type Grain,
  HEAT_COLS,
  HEAT_METRICS,
  HEAT_ROWS,
  type HeatCol,
  type HeatMetric,
  type HeatRow,
} from "@/lib/filters"
import { channelLabel, dayLabel, monthLabel, num, pct, usd, usdTick } from "@/lib/format"
import { DIMENSIONS, type Dimension } from "@/lib/types"
import { Card, Empty, Kpi, KpiRow, Segmented, Select } from "../blocks"
import type { ViewProps } from "../dashboard"
import { EChart, INK, RAMP, STONE, SURFACE } from "../echart"
import { NO_TOKEN_BILL } from "./common"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const TOP = 14 // dimension rows shown; the rest are "Other"
const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7

/** One measured row of the heatmap's input: a day, its value, and how to label it per dimension. */
type Point = {
  d: string
  v: number
  key: (dim: Dimension) => string
  raw: (dim: Dimension) => string
}

/**
 * What a cell is, by grain. Daily: a day of the week (or month), by calendar week, month or a
 * dimension. Weekly: a calendar week (across the range), or a week of the month by month for the
 * calendar layout. Monthly: a month (across the range), or a month of the year by year.
 */
type ColKind = HeatCol | "week" | "weekOfMonth" | "monthOfYear"
type RowKind = "week" | "month" | "year"
const WEEK_OF_MONTH: Record<string, string> = {
  W1: "1–7",
  W2: "8–14",
  W3: "15–21",
  W4: "22–28",
  W5: "29–31",
}
const SHORT_DAY = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const shortDay = (d: string) => SHORT_DAY.format(new Date(`${d}T00:00:00Z`))
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function layoutFor(
  row: HeatRow,
  col: HeatCol,
  grain: Grain,
): { colKind: ColKind; rowKind: RowKind | null } {
  const calendar = row === "week" || row === "month"
  if (grain === "week")
    return { colKind: calendar ? "weekOfMonth" : "week", rowKind: calendar ? "month" : null }
  if (grain === "month")
    return { colKind: calendar ? "monthOfYear" : "month", rowKind: calendar ? "year" : null }
  return { colKind: col, rowKind: calendar ? (row as RowKind) : null }
}

function colOf(col: ColKind, d: string): string {
  switch (col) {
    case "weekday":
      return WEEKDAYS[weekday(d)] ?? ""
    case "monthday":
      return String(Number(d.slice(8, 10)))
    case "week":
      return bucket(d, "week")
    case "weekOfMonth":
      return `W${Math.ceil(Number(d.slice(8, 10)) / 7)}` // days 1–7, 8–14, … 29–31
    case "monthOfYear":
      return d.slice(5, 7)
    default:
      return d.slice(0, 7)
  }
}
function calendarRow(row: RowKind | null, d: string): string | null {
  if (row === "week") return bucket(d, "week")
  if (row === "month") return d.slice(0, 7)
  if (row === "year") return d.slice(0, 4)
  return null
}
function colsFor(col: ColKind, allDays: string[]): string[] {
  if (col === "weekday") return WEEKDAYS
  if (col === "monthday") return Array.from({ length: 31 }, (_, i) => String(i + 1))
  if (col === "weekOfMonth") return ["W1", "W2", "W3", "W4", "W5"]
  if (col === "monthOfYear") return MONTHS.map((_, i) => String(i + 1).padStart(2, "0"))
  return [...new Set(allDays.map((d) => colOf(col, d)))] // week or month: the periods in the range
}

/**
 * Average per day, so cells are comparable: a cell's total over the number of calendar days in
 * the window that fall in it (a calendar week x weekday cell is one day; a team x Monday cell is
 * every Monday in the window; a team x week cell is that week's days in the window, so a partial
 * first or last week compares fairly).
 */
export function heatmap(
  points: readonly Point[],
  win: [string, string],
  row: HeatRow,
  col: HeatCol,
  grain: Grain = "day",
) {
  const { colKind, rowKind } = layoutFor(row, col, grain)
  const dim = rowKind ? null : (row as Dimension)
  const totals = new Map<string, number>()
  if (dim) for (const p of points) totals.set(p.key(dim), (totals.get(p.key(dim)) ?? 0) + p.v)
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  const keep = new Set(ranked.slice(0, TOP))
  const rowOf = (p: Point) => {
    if (!dim) return calendarRow(rowKind, p.d) ?? ""
    const k = p.key(dim)
    return keep.has(k) ? k : "Other"
  }
  const allDays = days(win)
  const cols = colsFor(colKind, allDays)
  const rows = dim
    ? [...ranked.slice(0, TOP), ...(ranked.length > TOP ? ["Other"] : [])]
    : [...new Set(allDays.map((d) => calendarRow(rowKind, d) ?? ""))]
  // Calendar days per cell (calendar rows) or per column (dimension rows).
  const count = new Map<string, number>()
  for (const d of allDays) {
    const k = `${dim ? "*" : calendarRow(rowKind, d)}|${colOf(colKind, d)}`
    count.set(k, (count.get(k) ?? 0) + 1)
  }
  const sum = new Map<string, number>()
  for (const p of points) {
    const k = `${rowOf(p)}|${colOf(colKind, p.d)}`
    sum.set(k, (sum.get(k) ?? 0) + p.v)
  }
  const cells: [number, number, number, number][] = [] // col, row, avg per day, days
  let max = 0
  rows.forEach((r, y) => {
    cols.forEach((c, x) => {
      const n = count.get(`${dim ? "*" : r}|${c}`) ?? 0
      if (!n) return // e.g. the 31st of a 30-day month, or a week outside the window
      const v = (sum.get(`${r}|${c}`) ?? 0) / n
      max = Math.max(max, v)
      cells.push([x, y, v, n])
    })
  })
  return { rows, cols, cells, max, dim, colKind, rowKind }
}

export function PatternsView({ data, filters, win, setMany, pick }: ViewProps) {
  const { row, col, metric } = filters.heat
  const grain = filters.grain
  const spend = slice(data.spend, win, filters.dims)
  const usage = slice(data.usage, win, filters.dims)
  const label = (dim: Dimension, r: Record<string, unknown>) =>
    dim === "app"
      ? String(r.appName ?? "")
      : dim === "channel"
        ? channelLabel(String(r.channel))
        : dim === "vendor"
          ? vendorLabel(String(r.vendor))
          : String(r[dim] ?? "(n/a)")
  const asPoint = (r: Record<string, unknown> & { d: string }, v: number): Point => ({
    d: r.d,
    v,
    key: (dim) => label(dim, r),
    raw: (dim) => String(r[dim] ?? ""),
  })
  const points: Point[] =
    metric === "usd"
      ? spend.map((r) => asPoint(r as unknown as Record<string, unknown> & { d: string }, r.usd))
      : metric === "requests"
        ? usage.map((r) =>
            asPoint(r as unknown as Record<string, unknown> & { d: string }, r.requests),
          )
        : [
            ...spend
              .filter((r) => !NO_TOKEN_BILL.has(r.channel))
              .map((r) =>
                asPoint(r as unknown as Record<string, unknown> & { d: string }, r.tokens),
              ),
            ...usage
              .filter((r) => NO_TOKEN_BILL.has(r.channel))
              .map((r) =>
                asPoint(
                  r as unknown as Record<string, unknown> & { d: string },
                  r.input + r.cached + r.cacheWrite + r.output,
                ),
              ),
          ]
  const fmt = metric === "usd" ? usd : num
  const h = heatmap(points, win, row, col, grain)

  // Headline patterns, independent of the rows chosen.
  const byWeekday = heatmap(points, win, "month", "weekday")
  const weekdayAvg = WEEKDAYS.map((_, i) => {
    const cells = byWeekday.cells.filter((c) => c[0] === i)
    const n = cells.reduce((a, c) => a + c[3], 0)
    return n ? cells.reduce((a, c) => a + c[2] * c[3], 0) / n : 0
  })
  const total = points.reduce((a, p) => a + p.v, 0)
  const weekend = points.filter((p) => weekday(p.d) >= 5).reduce((a, p) => a + p.v, 0)
  const dayTotals = new Map<string, number>()
  for (const p of points) dayTotals.set(p.d, (dayTotals.get(p.d) ?? 0) + p.v)
  const [peakDay, peakValue] = [...dayTotals.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0]
  const ranked = weekdayAvg.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v)
  const mean = weekdayAvg.reduce((a, v) => a + v, 0) / 7 || 1
  const busiest = ranked[0]
  const quietest = ranked.at(-1)

  const rowLabel = (r: string) =>
    h.rowKind === "week" ? `w/c ${dayLabel(r)}` : h.rowKind === "month" ? monthLabel(r) : r
  const colLabel = (c: string) =>
    h.colKind === "month"
      ? monthLabel(c)
      : h.colKind === "week"
        ? shortDay(c)
        : h.colKind === "monthOfYear"
          ? (MONTHS[Number(c) - 1] ?? c)
          : h.colKind === "weekOfMonth"
            ? (WEEK_OF_MONTH[c] ?? c)
            : c
  const height = Math.min(1400, Math.max(260, h.rows.length * 28 + 90))
  const option = {
    tooltip: {
      formatter: (p: { value: [number, number, number, number] }) => {
        const [x, y, v, n] = p.value
        const c = h.cols[x] ?? ""
        const when =
          h.colKind === "weekday"
            ? WEEKDAY_NAMES[WEEKDAYS.indexOf(c)]
            : h.colKind === "week"
              ? `week of ${dayLabel(c)}`
              : colLabel(c)
        return `${rowLabel(h.rows[y] ?? "")} · ${when}<br/><b>${fmt(v)}</b> ${
          n > 1 ? `average per day, over ${n} days` : "that day"
        }`
      },
    },
    grid: { left: 0, right: 0, top: 0, bottom: 48, containLabel: true },
    xAxis: {
      type: "category",
      data: h.cols.map(colLabel),
      splitArea: { show: false },
      axisLine: { show: false },
      // Timelines (weeks, months across the range) label what fits; fixed sets label every column.
      axisLabel:
        h.colKind === "week" || h.colKind === "month"
          ? { rotate: h.cols.length > 12 ? 45 : 0 }
          : { interval: 0, rotate: 0 },
    },
    yAxis: {
      type: "category",
      data: h.rows.map(rowLabel),
      inverse: true,
      axisLine: { show: false },
      axisLabel: { interval: h.rows.length > 40 ? Math.ceil(h.rows.length / 40) - 1 : 0 },
    },
    visualMap: {
      dimension: 2, // a cell is [column, row, average per day, days]: colour by the average
      min: 0,
      max: h.max || 1,
      calculable: true,
      orient: "horizontal",
      left: 0,
      bottom: 0,
      itemHeight: 160,
      itemWidth: 10,
      text: ["more", "less"],
      formatter: (v: number) => fmt(v),
      inRange: { color: RAMP },
    },
    series: [
      {
        type: "heatmap",
        data: h.cells,
        itemStyle: { borderColor: SURFACE, borderWidth: 2, borderRadius: 4 },
        emphasis: { itemStyle: { borderColor: INK, borderWidth: 1 } },
        progressive: 0,
      },
    ],
  }
  const weekdayOption = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => `${fmt(v)} a day` },
    grid: { left: 0, right: 0, top: 8, bottom: 0, containLabel: true },
    xAxis: { type: "category", data: WEEKDAYS },
    yAxis: { type: "value", axisLabel: { formatter: metric === "usd" ? usdTick : num } },
    series: [
      {
        type: "bar",
        barMaxWidth: 64,
        data: weekdayAvg.map((v, i) => ({
          value: v,
          itemStyle: { color: i >= 5 ? STONE.line : INK, borderRadius: [3, 3, 0, 0] },
        })),
      },
    ],
  }
  const what = HEAT_METRICS[metric].toLowerCase()
  // Weekly and monthly have one calendar layout (week of month by month, month by year).
  const calendarRows: Partial<Record<HeatRow, string>> =
    grain === "day"
      ? { week: "Calendar week", month: "Month" }
      : { week: grain === "week" ? "Month" : "Year" }
  const rowOptions = {
    ...calendarRows,
    ...Object.fromEntries(
      Object.entries(DIMENSIONS).filter(
        ([k]) => metric !== "requests" || !["tokenType", "channelType"].includes(k),
      ),
    ),
  } as Record<HeatRow, string>
  const shownRow: HeatRow = grain !== "day" && row === "month" ? "week" : row
  const colOptions = (
    row === "week" || row === "month"
      ? Object.fromEntries(Object.entries(HEAT_COLS).filter(([k]) => k !== "month"))
      : HEAT_COLS
  ) as Record<HeatCol, string>

  return (
    <div className="view">
      <KpiRow>
        <Kpi
          label="Busiest weekday"
          value={busiest && total ? (WEEKDAY_NAMES[busiest.i] ?? "—") : "—"}
          hint={
            busiest && total
              ? `${fmt(busiest.v)} a day · ${pct(busiest.v / mean - 1)} above the average day`
              : undefined
          }
        />
        <Kpi
          label="Quietest weekday"
          value={quietest && total ? (WEEKDAY_NAMES[quietest.i] ?? "—") : "—"}
          hint={quietest && total ? `${fmt(quietest.v)} a day` : undefined}
        />
        <Kpi
          label="Weekend share"
          value={pct(total ? weekend / total : null)}
          info="Saturday and Sunday's share of the range; an even week would be 28.6%"
        />
        <Kpi
          label="Peak day"
          value={peakDay ? dayLabel(peakDay).replace(/, \d{4}$/, "") : "—"}
          hint={
            peakDay
              ? `${WEEKDAY_NAMES[weekday(peakDay)]}, ${peakDay.slice(0, 4)} · ${fmt(peakValue)} ${what}`
              : undefined
          }
        />
      </KpiRow>

      <Card
        title={
          grain === "day"
            ? `${HEAT_METRICS[metric]} by day`
            : `${HEAT_METRICS[metric]} per day, by ${grain}`
        }
        id="pt-heat"
        actions={
          <>
            <Segmented<HeatMetric>
              label="Measure"
              value={metric}
              options={HEAT_METRICS}
              onChange={(v) => setMany({ hmetric: v === "usd" ? null : v })}
            />
            <Select<HeatRow>
              label="Rows"
              value={shownRow}
              options={rowOptions}
              onChange={(v) => setMany({ hrow: v === "week" ? null : v })}
            />
            {/* Columns are a choice only by day; weekly and monthly columns are the periods themselves. */}
            {grain === "day" && (
              <Select<HeatCol>
                label="Columns"
                value={col}
                options={colOptions}
                onChange={(v) => setMany({ hcol: v === "weekday" ? null : v })}
              />
            )}
          </>
        }
      >
        {h.cells.length && h.max > 0 ? (
          <EChart
            option={option}
            height={height}
            label={`Heatmap of ${what} per day by ${rowOptions[shownRow] ?? HEAT_ROWS[row]} and ${grain === "day" ? HEAT_COLS[col] : grain === "week" ? "week" : "month"}`}
            onClick={(p) => {
              const y = (p.value as number[] | undefined)?.[1]
              const name = y === undefined ? undefined : h.rows[y]
              if (!h.dim || !name || name === "Other") return
              const hit = points.find((pt) => pt.key(h.dim as Dimension) === name)
              if (hit) pick({ [h.dim as Dimension]: hit.raw(h.dim as Dimension) })
            }}
          />
        ) : (
          <Empty>No {what}</Empty>
        )}
      </Card>

      <Card title="Average day of the week" id="pt-weekday">
        {total ? (
          <EChart
            option={weekdayOption}
            height={240}
            label={`Average ${what} by day of the week`}
          />
        ) : (
          <Empty>No {what}</Empty>
        )}
      </Card>
    </div>
  )
}
