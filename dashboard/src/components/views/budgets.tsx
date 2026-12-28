"use client"

import { matches } from "@/lib/cube"
import { monthLabel, pct, usd, usdTick } from "@/lib/format"
import {
  Card,
  ClickRow,
  DataTable,
  Empty,
  Key,
  Kpi,
  KpiRow,
  Select,
  Td,
  Th,
  ThAction,
} from "../blocks"
import type { ViewProps } from "../dashboard"
import { EChart, INK, PALETTE, STATUS, SURFACE } from "../echart"
import { pickMonth } from "./common"

/** The legend mark for the budget line: two dashes, not a swatch. */
const DASH = "path://M0 4h4v2h-4zM6 4h4v2h-4z"

/** The marks of one budget row, as the chart draws them. */
const BULLET_KEY = [
  { name: "Spend so far", mark: <span aria-hidden className="h-2 w-4 bg-foreground" /> },
  { name: "Run-rate forecast", mark: <span aria-hidden className="h-3.5 w-4 bg-foreground/20" /> },
  { name: "Budget", mark: <span aria-hidden className="mx-1.5 h-3.5 w-1 bg-foreground" /> },
]

export function BudgetsView({ data, filters, latest, set, pick }: ViewProps) {
  const rows = data.budget.filter((b) => matches(b, filters.dims))
  const months = [...new Set(rows.map((b) => b.month))].sort()
  const month = pickMonth(filters, months, latest)
  const now = rows
    .filter((b) => b.month === month && (b.budget > 0 || b.spend > 0))
    .sort((a, b) => b.forecast - a.forecast)
  const budget = now.reduce((s, b) => s + b.budget, 0)
  const spent = now.reduce((s, b) => s + b.spend, 0)
  const forecast = now.reduce((s, b) => s + b.forecast, 0)
  const status = (b: (typeof now)[number]) =>
    !b.budget
      ? "neutral"
      : b.forecast > b.budget
        ? "bad"
        : b.forecast > 0.8 * b.budget
          ? "warn"
          : "good"
  const color = { neutral: STATUS.neutral, bad: STATUS.bad, warn: STATUS.warn, good: INK }
  const bars = [...now].reverse()
  const bullet = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (ps: { dataIndex: number }[]) => {
        const b = bars[ps[0]?.dataIndex ?? 0]
        return b
          ? `<b>${b.teamEnv}</b><br/>spend ${usd(b.spend)} · forecast ${usd(b.forecast)}<br/>budget ${usd(b.budget)} (${pct(b.budget ? b.forecast / b.budget : null, 0)})`
          : ""
      },
    },
    grid: { left: 0, right: 0, top: 8, bottom: 0, containLabel: true },
    xAxis: { type: "value", axisLabel: { formatter: usdTick } },
    // Forecast ÷ budget on a right-hand axis, so the figure never collides with a bar or tick.
    yAxis: [
      { type: "category", data: bars.map((b) => b.teamEnv) },
      {
        type: "category",
        position: "right",
        data: bars.map((b) => (b.budget ? pct(b.forecast / b.budget, 0) : "no budget")),
        axisLine: { show: false },
        axisTick: { show: false },
        axisPointer: { show: false },
        axisLabel: { color: INK, fontWeight: 600 },
      },
    ],
    series: [
      {
        name: "Forecast",
        type: "bar",
        barWidth: 18,
        data: bars.map((b) => ({
          value: b.forecast,
          itemStyle: { color: `${color[status(b)]}33` },
        })),
      },
      {
        name: "Spend",
        type: "bar",
        yAxisIndex: 1, // its own axis, or the two bars would share the row instead of overlapping
        barWidth: 8,
        data: bars.map((b) => ({ value: b.spend, itemStyle: { color: color[status(b)] } })),
      },
      {
        name: "Budget",
        type: "scatter",
        symbol: "rect",
        symbolSize: [5, 24],
        data: bars.map((b) => (b.budget ? b.budget : null)),
        itemStyle: { color: INK, borderColor: SURFACE, borderWidth: 1 },
        z: 5,
      },
    ],
  }
  const teams = [...new Set(rows.filter((b) => b.budget > 0).map((b) => b.teamEnv))]
  const trend = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => usd(v) },
    legend: {
      top: 0,
      data: [...teams.slice(0, 10).map((name) => ({ name })), { name: "Total budget", icon: DASH }],
    },
    grid: { left: 0, right: 0, top: 32, bottom: 0, containLabel: true },
    xAxis: { type: "category", data: months.map(monthLabel) },
    yAxis: { type: "value", axisLabel: { formatter: usdTick } },
    series: [
      ...teams.slice(0, 10).map((t, i) => ({
        name: t,
        type: "bar",
        stack: "s",
        barMaxWidth: 40,
        color: PALETTE[i % PALETTE.length],
        data: months.map((m) => rows.find((b) => b.month === m && b.teamEnv === t)?.spend ?? 0),
      })),
      {
        name: "Total budget",
        type: "line",
        step: "middle", // a budget holds for its whole month
        color: INK,
        lineStyle: { type: "dashed" },
        data: months.map((m) =>
          rows.filter((b) => b.month === m).reduce((s, b) => s + b.budget, 0),
        ),
      },
    ],
  }
  const isCurrent = month === `${latest.slice(0, 7)}-01`
  const runway = now
    .filter((b) => b.budget > 0 && isCurrent)
    .map((b) => {
      const daily = b.daysElapsed ? b.spend / b.daysElapsed : 0
      const left = b.budget - b.spend
      const days = daily > 0 ? left / daily : Infinity
      return { ...b, daily, days }
    })
    .sort((a, b) => a.days - b.days)

  return (
    <div className="view">
      {/* Closer than a section apart: the month sets these figures. */}
      <div className="flex flex-col gap-(--section-pad)">
        <Select
          label="Month"
          value={month}
          options={Object.fromEntries(months.map((m) => [m, monthLabel(m)]))}
          onChange={(v) => set("month", v)}
        />
        <KpiRow>
          <Kpi label={`Budget · ${monthLabel(month)}`} value={usd(budget)} />
          <Kpi
            label="Spend so far"
            value={usd(spent)}
            hint={`${pct(budget ? spent / budget : null, 0)} of budget`}
          />
          <Kpi
            label="Forecast (run rate)"
            value={usd(forecast)}
            tone={forecast > budget ? "bad" : forecast > 0.8 * budget ? "warn" : "good"}
            hint={`${pct(budget ? forecast / budget : null, 0)} of budget by month end`}
          />
          <Kpi
            label="Over budget (forecast)"
            value={String(now.filter((b) => status(b) === "bad").length)}
            tone={now.some((b) => status(b) === "bad") ? "bad" : "good"}
            hint={
              now
                .filter((b) => status(b) === "bad")
                .map((b) => b.teamEnv)
                .join(", ") || "none"
            }
          />
        </KpiRow>
      </div>
      <Card title="Budget vs actual" id="bu-bullet">
        {now.length ? (
          <>
            <Key className="mb-3" items={BULLET_KEY} />
            <EChart
              option={bullet}
              height={Math.max(220, now.length * 34)}
              label="Budget against spend and forecast per team env"
              onClick={(p) => {
                const teamEnv = bars[p.dataIndex ?? -1]?.teamEnv
                if (teamEnv) pick({ teamEnv })
              }}
            />
          </>
        ) : (
          <Empty>No budgets for {monthLabel(month)}</Empty>
        )}
      </Card>
      <div className="view-pair xl:grid-cols-2">
        <Card title="Monthly spend against budget" id="bu-trend">
          {months.length ? (
            <EChart
              option={trend}
              height={360}
              label="Monthly spend by team env against total budget"
            />
          ) : (
            <Empty>No months</Empty>
          )}
        </Card>
        <Card
          title="Days of budget left"
          subtitle={isCurrent ? undefined : "For the current month only"}
          id="bu-runway"
        >
          {runway.length ? (
            <DataTable>
              <thead>
                <tr>
                  <Th>Team env</Th>
                  <Th right>Per day</Th>
                  <Th right>Left</Th>
                  <Th right>Runs out in</Th>
                  <ThAction />
                </tr>
              </thead>
              <tbody>
                {runway.map((r) => (
                  <ClickRow
                    key={r.teamEnv}
                    onSelect={() => pick({ teamEnv: r.teamEnv })}
                    label={`Filter to ${r.teamEnv}`}
                  >
                    <Td strong>{r.teamEnv}</Td>
                    <Td right>{usd(r.daily)}</Td>
                    <Td right>{usd(r.budget - r.spend)}</Td>
                    <Td right>
                      <span
                        className={
                          r.days < r.daysInMonth - r.daysElapsed ? "font-medium text-bad" : ""
                        }
                      >
                        {Number.isFinite(r.days)
                          ? r.days <= 0
                            ? "exhausted"
                            : `${Math.floor(r.days)} days`
                          : "—"}
                      </span>
                    </Td>
                  </ClickRow>
                ))}
              </tbody>
            </DataTable>
          ) : (
            <Empty>Nothing to project</Empty>
          )}
        </Card>
      </div>
    </div>
  )
}
