"use client"

import { matches } from "@/lib/cube"
import { channelLabel, monthLabel, num, perM, signedUsd, usd, usdTick } from "@/lib/format"
import type { MonthlyRow } from "@/lib/types"
import { Brand, Card, ClickRow, DataTable, Empty, Select, Td, Th, ThAction } from "../blocks"
import type { ViewProps } from "../dashboard"
import { EChart, INK, STATUS, STONE } from "../echart"
import { decomposition, pickMonth, verdict } from "./common"

const driverOf = (r: MonthlyRow) => {
  if (r.status !== "continuing") return r.status
  if (r.other) return "no token data"
  return Math.abs(r.price) > Math.abs(r.volume) ? "price" : "volume"
}

export function DriversView({ data, filters, latest, set, pick }: ViewProps) {
  const rows = data.monthly.filter((r) => matches(r, filters.dims))
  const months = [...new Set(data.monthly.map((r) => r.month))].sort()
  const month = pickMonth(filters, months, latest)
  const these = rows.filter((r) => r.month === month)
  const d = decomposition(these)
  const steps: [string, number][] = [
    ["Volume", d.volume],
    ["Mix", d.mix],
    ["Price", d.price],
    ["New", d.fresh],
    ["Stopped", d.stopped],
    ["No token data", d.other],
  ]
  const labels = ["Previous month", ...steps.map(([n]) => n), "This month"]
  const base: (number | string)[] = ["-"],
    up: (number | string)[] = [d.s0],
    down: (number | string)[] = ["-"]
  let level = d.s0
  const levels = [level]
  for (const [, v] of steps) {
    base.push(v >= 0 ? level : level + v)
    up.push(v >= 0 ? v : "-")
    down.push(v < 0 ? -v : "-")
    level += v
    levels.push(level)
  }
  base.push("-")
  up.push(d.s1)
  down.push("-")
  // Zoom the axis to the levels the bridge passes through: effects are small next to the totals.
  const lo = Math.min(...levels, d.s1)
  const hi = Math.max(...levels, d.s1)
  const axisMin = Math.max(0, lo - Math.max((hi - lo) * 0.25, hi * 0.01))
  // Each bar carries its amount, with its sign, so up and down never rest on colour alone.
  const amount = {
    show: true,
    fontSize: 12,
    fontWeight: 600,
    color: INK,
    formatter: (p: { dataIndex: number }) => {
      const total = p.dataIndex === 0 ? d.s0 : p.dataIndex === labels.length - 1 ? d.s1 : null
      if (total !== null) return usd(total)
      const v = steps[p.dataIndex - 1]?.[1] ?? 0
      return Math.abs(v) < 0.005 ? "" : signedUsd(v)
    },
  }
  const waterfall = {
    tooltip: {
      confine: true,
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (ps: { dataIndex: number }[]) => {
        const i = ps[0]?.dataIndex ?? 0
        const v = i === 0 ? d.s0 : i === labels.length - 1 ? d.s1 : (steps[i - 1]?.[1] ?? 0)
        return `${labels[i]}<br/><b>${i > 0 && i < labels.length - 1 && v > 0 ? "+" : ""}${usd(v)}</b>`
      },
    },
    grid: { left: 0, right: 0, top: 24, bottom: 0, containLabel: true },
    xAxis: { type: "category", data: labels, axisLabel: { interval: 0 } },
    yAxis: { type: "value", min: axisMin, axisLabel: { formatter: usdTick } },
    series: [
      {
        type: "bar",
        stack: "w",
        data: base,
        itemStyle: { color: "transparent", borderWidth: 0 },
        emphasis: { disabled: true },
        tooltip: { show: false },
      },
      {
        type: "bar",
        stack: "w",
        data: up,
        barMaxWidth: 64,
        label: { ...amount, position: "top" },
        itemStyle: {
          borderRadius: 3,
          color: (p: { dataIndex: number }) =>
            p.dataIndex === 0 || p.dataIndex === labels.length - 1 ? INK : STATUS.bad,
        },
      },
      {
        type: "bar",
        stack: "w",
        data: down,
        barMaxWidth: 64,
        label: { ...amount, position: "bottom" },
        itemStyle: { borderRadius: 3, color: STATUS.good },
      },
    ],
  }
  // Month by month: spend with its tokens and blended price, for the trend behind the bridge.
  const firstDay = data.firstDay
  const partial = (m: string) => firstDay > m && firstDay.slice(0, 7) === m.slice(0, 7)
  const trend = months.map((m) => {
    const r = rows.filter((x) => x.month === m)
    const usd_ = r.reduce((s, x) => s + x.usd, 0),
      tok = r.reduce((s, x) => s + x.tokens, 0)
    return { m, usd: usd_, tok, price: tok ? (usd_ / tok) * 1e6 : null }
  })
  // Three measures in three units: a panel each over one shared time axis, never two scales on one plot.
  const months_ = trend.map((t) => `${monthLabel(t.m)}${partial(t.m) ? " (partial)" : ""}`)
  const panels = [
    {
      name: "Spend",
      type: "bar",
      color: INK,
      data: trend.map((t) => t.usd),
      tick: usdTick,
      fmt: usd,
    },
    {
      name: "Tokens",
      type: "line",
      color: "#2F659F",
      data: trend.map((t) => t.tok),
      tick: num,
      fmt: num,
    },
    {
      name: "$ / 1M tokens",
      type: "line",
      color: STATUS.bad,
      data: trend.map((t) => t.price),
      tick: usdTick,
      fmt: perM,
    },
  ]
  const PANEL = { height: 100, gap: 48, top: 28 }
  const trendChart = {
    tooltip: { trigger: "axis" },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    grid: panels.map((_, i) => ({
      left: 48,
      right: 0,
      top: PANEL.top + i * (PANEL.height + PANEL.gap),
      height: PANEL.height,
      containLabel: false, // the same left edge for all three, whatever their labels
    })),
    xAxis: panels.map((_, i) => ({
      type: "category",
      gridIndex: i,
      data: months_,
      axisLabel: { show: i === panels.length - 1 },
    })),
    yAxis: panels.map((p, i) => ({
      type: "value",
      gridIndex: i,
      name: p.name,
      nameGap: 12,
      nameTextStyle: {
        align: "left",
        color: INK,
        fontSize: 13,
        fontWeight: 600,
        padding: [0, 0, 0, -48],
      },
      splitNumber: 2,
      axisLabel: { formatter: p.tick, color: STONE.text },
    })),
    series: panels.map((p, i) => ({
      name: p.name,
      type: p.type,
      xAxisIndex: i,
      yAxisIndex: i,
      data: p.data,
      color: p.color,
      barMaxWidth: 28,
      tooltip: { valueFormatter: (v: number | null) => p.fmt(v) },
    })),
  }
  const movers = [...these]
    .sort((a, b) => Math.abs(b.usd - b.prevUsd) - Math.abs(a.usd - a.prevUsd))
    .slice(0, 15)

  return (
    <div className="view">
      <Card
        title="Change from last month"
        id="dr-bridge"
        actions={
          <Select
            label="Month"
            value={month}
            options={Object.fromEntries(months.map((m) => [m, monthLabel(m)]))}
            onChange={(v) => set("month", v)}
          />
        }
      >
        <p className="mb-6 max-w-prose text-[16px] leading-relaxed text-pretty">
          {verdict(d)}
          {partialNote(month, latest) && (
            <span className="ml-1 font-normal text-muted-foreground">
              {partialNote(month, latest)}
            </span>
          )}
        </p>
        {these.length ? (
          <EChart
            option={waterfall}
            height={320}
            minWidth={680}
            label="Spend bridge from previous month to this month"
          />
        ) : (
          <Empty>No monthly data</Empty>
        )}
      </Card>
      <Card title="Spend, tokens and price by month" id="dr-trend">
        {trend.length ? (
          <EChart option={trendChart} height={448} label="Monthly spend, tokens and price" />
        ) : (
          <Empty>No months</Empty>
        )}
      </Card>
      <Card title={`Largest changes in ${monthLabel(month)}`} id="dr-movers">
        <DataTable>
          <thead>
            <tr>
              <Th>App</Th>
              <Th>Model</Th>
              <Th>Channel</Th>
              <Th right>Previous</Th>
              <Th right>This month</Th>
              <Th right>Volume</Th>
              <Th right>Price</Th>
              <Th>Driver</Th>
              <ThAction />
            </tr>
          </thead>
          <tbody>
            {movers.map((r) => {
              const drv = driverOf(r)
              return (
                <ClickRow
                  key={`${r.channel}|${r.teamEnv}|${r.app}|${r.model}`}
                  onSelect={() => pick({ app: r.app || null, model: r.model })}
                  label={`Filter to ${r.appName} on ${r.model}`}
                >
                  <Td strong>{r.appName}</Td>
                  <Td>{r.model}</Td>
                  <Td>
                    <Brand name={r.channel}>{channelLabel(r.channel)}</Brand>
                  </Td>
                  <Td right>{usd(r.prevUsd)}</Td>
                  <Td right>{usd(r.usd)}</Td>
                  <Td right>{usd(cents(r.volume))}</Td>
                  <Td right>{usd(cents(r.price))}</Td>
                  <Td>{drv}</Td>
                </ClickRow>
              )
            })}
          </tbody>
        </DataTable>
        {movers.length === 0 && <Empty>No movers</Empty>}
      </Card>
    </div>
  )
}

/** A driver under half a cent is rounding left over from the split: show it as zero. */
const cents = (v: number) => (Math.abs(v) < 0.005 ? 0 : v)

/** The running month is compared with a whole one: say so, or a falling bar reads as a real drop. */
function partialNote(month: string, latest: string): string | null {
  if (latest.slice(0, 7) !== month.slice(0, 7)) return null
  const [y, m] = month.split("-").map(Number) as [number, number]
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const day = Number(latest.slice(8, 10))
  return day < daysInMonth
    ? `Month to date: ${day} of ${daysInMonth} days, against all of last month.`
    : null
}
