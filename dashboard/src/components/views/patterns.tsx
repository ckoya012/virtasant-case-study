"use client";

import { slice } from "@/lib/cube";
import {
  bucket,
  days,
  HEAT_COLS,
  HEAT_METRICS,
  HEAT_ROWS,
  type HeatCol,
  type HeatMetric,
  type HeatRow,
} from "@/lib/filters";
import { channelLabel, dayLabel, monthLabel, num, pct, usd } from "@/lib/format";
import type { Dimension } from "@/lib/types";
import { Card, Empty, Kpi, KpiRow, Segmented, Select } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, PALETTE } from "../echart";
import { NO_TOKEN_BILL } from "./common";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TOP = 14; // dimension rows shown; the rest are "Other"
const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

/** One measured row of the heatmap's input: a day, its value, and how to label it per dimension. */
type Point = { d: string; v: number; key: (dim: Dimension) => string; raw: (dim: Dimension) => string };

function colOf(col: HeatCol, d: string): string {
  if (col === "weekday") return WEEKDAYS[weekday(d)] ?? "";
  if (col === "monthday") return String(Number(d.slice(8, 10)));
  return d.slice(0, 7);
}
function calendarRow(row: HeatRow, d: string): string | null {
  if (row === "week") return bucket(d, "week");
  if (row === "month") return d.slice(0, 7);
  return null;
}

/**
 * Average per day, so cells are comparable: a cell's total over the number of calendar days in
 * the window that fall in it (a calendar week x weekday cell is one day; a team x Monday cell is
 * every Monday in the window).
 */
export function heatmap(points: readonly Point[], win: [string, string], row: HeatRow, col: HeatCol) {
  const dim = row === "week" || row === "month" ? null : (row as Dimension);
  const totals = new Map<string, number>();
  if (dim) for (const p of points) totals.set(p.key(dim), (totals.get(p.key(dim)) ?? 0) + p.v);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const keep = new Set(ranked.slice(0, TOP));
  const rowOf = (p: Point) => {
    if (!dim) return calendarRow(row, p.d) ?? "";
    const k = p.key(dim);
    return keep.has(k) ? k : "Other";
  };
  const allDays = days(win);
  const cols =
    col === "weekday"
      ? WEEKDAYS
      : col === "monthday"
        ? Array.from({ length: 31 }, (_, i) => String(i + 1))
        : [...new Set(allDays.map((d) => d.slice(0, 7)))];
  const rows = dim
    ? [...ranked.slice(0, TOP), ...(ranked.length > TOP ? ["Other"] : [])]
    : [...new Set(allDays.map((d) => calendarRow(row, d) ?? ""))];
  // Calendar days per cell (calendar rows) or per column (dimension rows).
  const count = new Map<string, number>();
  for (const d of allDays) {
    const k = `${dim ? "*" : calendarRow(row, d)}|${colOf(col, d)}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const sum = new Map<string, number>();
  for (const p of points) {
    const k = `${rowOf(p)}|${colOf(col, p.d)}`;
    sum.set(k, (sum.get(k) ?? 0) + p.v);
  }
  const cells: [number, number, number, number][] = []; // col, row, avg per day, days
  let max = 0;
  rows.forEach((r, y) => {
    cols.forEach((c, x) => {
      const n = count.get(`${dim ? "*" : r}|${c}`) ?? 0;
      if (!n) return; // e.g. the 31st of a 30-day month, or a week outside the window
      const v = (sum.get(`${r}|${c}`) ?? 0) / n;
      max = Math.max(max, v);
      cells.push([x, y, v, n]);
    });
  });
  return { rows, cols, cells, max, dim };
}

export function PatternsView({ data, filters, win, set, setMany }: ViewProps) {
  const { row, col, metric } = filters.heat;
  const spend = slice(data.spend, win, filters.dims);
  const usage = slice(data.usage, win, filters.dims);
  const label = (dim: Dimension, r: Record<string, unknown>) =>
    dim === "app"
      ? String(r.appName ?? "")
      : dim === "channel"
        ? channelLabel(String(r.channel))
        : String(r[dim] ?? "(n/a)");
  const asPoint = (r: Record<string, unknown> & { d: string }, v: number): Point => ({
    d: r.d,
    v,
    key: (dim) => label(dim, r),
    raw: (dim) => String(r[dim] ?? ""),
  });
  const points: Point[] =
    metric === "usd"
      ? spend.map((r) => asPoint(r as unknown as Record<string, unknown> & { d: string }, r.usd))
      : metric === "requests"
        ? usage.map((r) => asPoint(r as unknown as Record<string, unknown> & { d: string }, r.requests))
        : [
            ...spend
              .filter((r) => !NO_TOKEN_BILL.has(r.channel))
              .map((r) => asPoint(r as unknown as Record<string, unknown> & { d: string }, r.tokens)),
            ...usage
              .filter((r) => NO_TOKEN_BILL.has(r.channel))
              .map((r) =>
                asPoint(
                  r as unknown as Record<string, unknown> & { d: string },
                  r.input + r.cached + r.cacheWrite + r.output,
                ),
              ),
          ];
  const fmt = metric === "usd" ? usd : num;
  const h = heatmap(points, win, row, col);

  // Headline patterns, independent of the rows chosen.
  const byWeekday = heatmap(points, win, "month", "weekday");
  const weekdayAvg = WEEKDAYS.map((_, i) => {
    const cells = byWeekday.cells.filter((c) => c[0] === i);
    const n = cells.reduce((a, c) => a + c[3], 0);
    return n ? cells.reduce((a, c) => a + c[2] * c[3], 0) / n : 0;
  });
  const total = points.reduce((a, p) => a + p.v, 0);
  const weekend = points.filter((p) => weekday(p.d) >= 5).reduce((a, p) => a + p.v, 0);
  const dayTotals = new Map<string, number>();
  for (const p of points) dayTotals.set(p.d, (dayTotals.get(p.d) ?? 0) + p.v);
  const [peakDay, peakValue] = [...dayTotals.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  const ranked = weekdayAvg.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  const mean = weekdayAvg.reduce((a, v) => a + v, 0) / 7 || 1;
  const busiest = ranked[0];
  const quietest = ranked.at(-1);

  const rowLabel = (r: string) =>
    row === "week" ? `w/c ${dayLabel(r)}` : row === "month" ? monthLabel(r) : r;
  const colLabel = (c: string) => (col === "month" ? monthLabel(c) : c);
  const height = Math.min(1400, Math.max(260, h.rows.length * 22 + 90));
  const option = {
    tooltip: {
      formatter: (p: { value: [number, number, number, number] }) => {
        const [x, y, v, n] = p.value;
        const c = h.cols[x] ?? "";
        const when = col === "weekday" ? WEEKDAY_NAMES[WEEKDAYS.indexOf(c)] : colLabel(c);
        return `${rowLabel(h.rows[y] ?? "")} · ${when}<br/><b>${fmt(v)}</b> ${
          n > 1 ? `average per day, over ${n} days` : "that day"
        }`;
      },
    },
    grid: { left: 8, right: 16, top: 8, bottom: 56, containLabel: true },
    xAxis: {
      type: "category",
      data: h.cols.map(colLabel),
      splitArea: { show: false },
      axisLabel: { interval: 0, rotate: col === "month" && h.cols.length > 12 ? 45 : 0 },
    },
    yAxis: {
      type: "category",
      data: h.rows.map(rowLabel),
      inverse: true,
      axisLabel: { interval: h.rows.length > 40 ? Math.ceil(h.rows.length / 40) - 1 : 0 },
    },
    visualMap: {
      dimension: 2, // a cell is [column, row, average per day, days]: colour by the average
      min: 0,
      max: h.max || 1,
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemHeight: 160,
      itemWidth: 10,
      text: ["more", "less"],
      textStyle: { color: "#6E6E73", fontSize: 11 },
      formatter: (v: number) => fmt(v),
      inRange: { color: ["#F2F7FD", "#9CC7F5", PALETTE[0], "#003E7E"] },
    },
    series: [
      {
        type: "heatmap",
        data: h.cells,
        itemStyle: { borderColor: "#fff", borderWidth: 1.5, borderRadius: 3 },
        emphasis: { itemStyle: { borderColor: "#1D1D1F", borderWidth: 1 } },
        progressive: 0,
      },
    ],
  };
  const weekdayOption = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => `${fmt(v)} a day` },
    grid: { left: 8, right: 12, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: WEEKDAYS },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => fmt(v) } },
    series: [
      {
        type: "bar",
        barMaxWidth: 36,
        data: weekdayAvg.map((v, i) => ({
          value: v,
          itemStyle: { color: i >= 5 ? "#9CC7F5" : PALETTE[0], borderRadius: [4, 4, 0, 0] },
        })),
      },
    ],
  };
  const what = HEAT_METRICS[metric].toLowerCase();
  const rowOptions = Object.fromEntries(
    Object.entries(HEAT_ROWS).filter(
      ([k]) => metric !== "requests" || !["tokenType", "channelType"].includes(k),
    ),
  ) as Record<HeatRow, string>;
  const colOptions = (
    row === "week" || row === "month"
      ? Object.fromEntries(Object.entries(HEAT_COLS).filter(([k]) => k !== "month"))
      : HEAT_COLS
  ) as Record<HeatCol, string>;

  return (
    <div className="grid gap-4">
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
          hint="Saturday and Sunday; 2 of 7 days is 28.6%"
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
        title={`When ${what === "spend" ? "we spend" : `${what} are used`}`}
        subtitle={`${HEAT_METRICS[metric]} per day by ${HEAT_ROWS[row].toLowerCase()} and ${HEAT_COLS[col].toLowerCase()}${
          h.dim ? " · click a row to filter" : ""
        }`}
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
              value={row}
              options={rowOptions}
              onChange={(v) => setMany({ hrow: v === "week" ? null : v })}
            />
            <Select<HeatCol>
              label="Columns"
              value={col}
              options={colOptions}
              onChange={(v) => setMany({ hcol: v === "weekday" ? null : v })}
            />
          </>
        }
      >
        {h.cells.length && h.max > 0 ? (
          <EChart
            option={option}
            height={height}
            label={`Heatmap of ${what} per day by ${HEAT_ROWS[row]} and ${HEAT_COLS[col]}`}
            onClick={(p) => {
              const y = (p.value as number[] | undefined)?.[1];
              const name = y === undefined ? undefined : h.rows[y];
              if (!h.dim || !name || name === "Other") return;
              const hit = points.find((pt) => pt.key(h.dim as Dimension) === name);
              if (hit) set(h.dim, hit.raw(h.dim));
            }}
          />
        ) : (
          <Empty>No {what} in this slice</Empty>
        )}
      </Card>

      <Card
        title="Average day of the week"
        subtitle={`${HEAT_METRICS[metric]} per day, over every week in the range; weekends lighter`}
        id="pt-weekday"
      >
        {total ? (
          <EChart option={weekdayOption} height={240} label={`Average ${what} by day of the week`} />
        ) : (
          <Empty>No {what} in this slice</Empty>
        )}
      </Card>
    </div>
  );
}
