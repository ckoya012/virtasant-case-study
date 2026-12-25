"use client";

import { matches } from "@/lib/cube";
import { monthLabel, pct, usd } from "@/lib/format";
import type { ViewProps } from "../dashboard";
import { EChart, PALETTE, STATUS } from "../echart";
import { Card, Empty, Kpi, Select, Td, Th } from "../ui";
import { pickMonth } from "./common";

export function BudgetsView({ data, filters, latest, set }: ViewProps) {
  const rows = data.budget.filter((b) => matches(b, filters.dims));
  const months = [...new Set(rows.map((b) => b.month))].sort();
  const month = pickMonth(filters, months, latest);
  const now = rows
    .filter((b) => b.month === month && (b.budget > 0 || b.spend > 0))
    .sort((a, b) => b.forecast - a.forecast);
  const budget = now.reduce((s, b) => s + b.budget, 0);
  const spent = now.reduce((s, b) => s + b.spend, 0);
  const forecast = now.reduce((s, b) => s + b.forecast, 0);
  const status = (b: (typeof now)[number]) =>
    !b.budget ? "neutral" : b.forecast > b.budget ? "bad" : b.forecast > 0.8 * b.budget ? "warn" : "good";
  const color = { neutral: STATUS.neutral, bad: STATUS.bad, warn: STATUS.warn, good: STATUS.good };
  const bars = [...now].reverse();
  const bullet = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (ps: { dataIndex: number }[]) => {
        const b = bars[ps[0]?.dataIndex ?? 0];
        return b
          ? `<b>${b.teamEnv}</b><br/>spend ${usd(b.spend)} · forecast ${usd(b.forecast)}<br/>budget ${usd(b.budget)} (${pct(b.budget ? b.forecast / b.budget : null, 0)})`
          : "";
      },
    },
    grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: "value", axisLabel: { formatter: (v: number) => usd(v) } },
    // Forecast ÷ budget on a right-hand axis, so the figure never collides with a bar or tick.
    yAxis: [
      { type: "category", data: bars.map((b) => b.teamEnv) },
      {
        type: "category",
        position: "right",
        data: bars.map((b) => (b.budget ? pct(b.forecast / b.budget, 0) : "no budget")),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#475569", fontWeight: 500 },
      },
    ],
    series: [
      {
        name: "Forecast",
        type: "bar",
        barWidth: 16,
        barGap: "-100%",
        data: bars.map((b) => ({ value: b.forecast, itemStyle: { color: `${color[status(b)]}33` } })),
      },
      {
        name: "Spend",
        type: "bar",
        barWidth: 8,
        data: bars.map((b) => ({ value: b.spend, itemStyle: { color: color[status(b)] } })),
      },
      {
        name: "Budget",
        type: "scatter",
        symbol: "rect",
        symbolSize: [3, 22],
        data: bars.map((b) => (b.budget ? b.budget : null)),
        itemStyle: { color: "#0F172A" },
        z: 5,
      },
    ],
  };
  const teams = [...new Set(rows.filter((b) => b.budget > 0).map((b) => b.teamEnv))];
  const trend = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => usd(v) },
    legend: { top: 0, type: "scroll" },
    grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: months.map(monthLabel) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => usd(v) } },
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
        color: "#0F172A",
        lineStyle: { type: "dashed" },
        data: months.map((m) => rows.filter((b) => b.month === m).reduce((s, b) => s + b.budget, 0)),
      },
    ],
  };
  const isCurrent = month === `${latest.slice(0, 7)}-01`;
  const runway = now
    .filter((b) => b.budget > 0 && isCurrent)
    .map((b) => {
      const daily = b.daysElapsed ? b.spend / b.daysElapsed : 0;
      const left = b.budget - b.spend;
      const days = daily > 0 ? left / daily : Infinity;
      return { ...b, daily, days };
    })
    .sort((a, b) => a.days - b.days);

  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Select
          label="Month"
          value={month}
          options={Object.fromEntries(months.map((m) => [m, monthLabel(m)]))}
          onChange={(v) => set("month", v)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label={`Budget · ${monthLabel(month)}`}
          value={usd(budget)}
          hint={`${now.filter((b) => b.budget > 0).length} team envs with a budget`}
        />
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
      </div>
      <Card
        title="Budget vs actual"
        subtitle="Solid = spend so far · light = run-rate forecast · dark tick = budget"
        id="bu-bullet"
      >
        {now.length ? (
          <EChart
            option={bullet}
            height={Math.max(220, now.length * 34)}
            label="Budget against spend and forecast per team env"
            onClick={(p) => p.name && set("teamEnv", p.name)}
          />
        ) : (
          <Empty>No budgets for {monthLabel(month)}</Empty>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Monthly spend against budget" id="bu-trend">
          {months.length ? (
            <EChart option={trend} height={300} label="Monthly spend by team env against total budget" />
          ) : (
            <Empty>No months</Empty>
          )}
        </Card>
        <Card
          title="Budget runway"
          subtitle={
            isCurrent
              ? "Days until each budget runs out at the current daily rate"
              : "Runway applies to the current month"
          }
          id="bu-runway"
        >
          {runway.length ? (
            <table className="w-full">
              <thead>
                <tr>
                  <Th>Team env</Th>
                  <Th right>Per day</Th>
                  <Th right>Left</Th>
                  <Th right>Runs out in</Th>
                </tr>
              </thead>
              <tbody>
                {runway.map((r) => (
                  <tr key={r.teamEnv}>
                    <Td strong>{r.teamEnv}</Td>
                    <Td right>{usd(r.daily)}</Td>
                    <Td right>{usd(r.budget - r.spend)}</Td>
                    <Td right>
                      <span
                        className={r.days < r.daysInMonth - r.daysElapsed ? "font-medium text-rose-700" : ""}
                      >
                        {Number.isFinite(r.days)
                          ? r.days <= 0
                            ? "exhausted"
                            : `${Math.floor(r.days)} days`
                          : "—"}
                      </span>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>Nothing to project</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
