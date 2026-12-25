"use client";

import { matches } from "@/lib/cube";
import { channelLabel, monthLabel, num, perM, usd } from "@/lib/format";
import type { MonthlyRow } from "@/lib/types";
import { Badge, Card, Empty, Select, Td, Th } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, STATUS } from "../echart";
import { decomposition, pickMonth, verdict } from "./common";

const driverOf = (r: MonthlyRow) => {
  if (r.status !== "continuing") return r.status;
  if (r.other) return "no token data";
  return Math.abs(r.price) > Math.abs(r.volume) ? "price" : "volume";
};

export function DriversView({ data, filters, latest, set }: ViewProps) {
  const rows = data.monthly.filter((r) => matches(r, filters.dims));
  const months = [...new Set(data.monthly.map((r) => r.month))].sort();
  const month = pickMonth(filters, months, latest);
  const these = rows.filter((r) => r.month === month);
  const d = decomposition(these);
  const steps: [string, number][] = [
    ["Volume", d.volume],
    ["Mix", d.mix],
    ["Price", d.price],
    ["New", d.fresh],
    ["Stopped", d.stopped],
    ["No token data", d.other],
  ];
  const labels = ["Previous month", ...steps.map(([n]) => n), "This month"];
  const base: (number | string)[] = ["-"],
    up: (number | string)[] = [d.s0],
    down: (number | string)[] = ["-"];
  let level = d.s0;
  const levels = [level];
  for (const [, v] of steps) {
    base.push(v >= 0 ? level : level + v);
    up.push(v >= 0 ? v : "-");
    down.push(v < 0 ? -v : "-");
    level += v;
    levels.push(level);
  }
  base.push("-");
  up.push(d.s1);
  down.push("-");
  // Zoom the axis to the levels the bridge passes through: effects are small next to the totals.
  const lo = Math.min(...levels, d.s1);
  const hi = Math.max(...levels, d.s1);
  const axisMin = Math.max(0, lo - Math.max((hi - lo) * 0.25, hi * 0.01));
  const waterfall = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (ps: { dataIndex: number }[]) => {
        const i = ps[0]?.dataIndex ?? 0;
        const v = i === 0 ? d.s0 : i === labels.length - 1 ? d.s1 : (steps[i - 1]?.[1] ?? 0);
        return `${labels[i]}<br/><b>${i > 0 && i < labels.length - 1 && v > 0 ? "+" : ""}${usd(v)}</b>`;
      },
    },
    grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: labels, axisLabel: { interval: 0 } },
    yAxis: { type: "value", min: axisMin, axisLabel: { formatter: (v: number) => usd(v) } },
    series: [
      {
        type: "bar",
        stack: "w",
        data: base,
        itemStyle: { color: "transparent" },
        emphasis: { disabled: true },
        tooltip: { show: false },
      },
      {
        type: "bar",
        stack: "w",
        data: up,
        barMaxWidth: 48,
        itemStyle: {
          borderRadius: 3,
          color: (p: { dataIndex: number }) =>
            p.dataIndex === 0 || p.dataIndex === labels.length - 1 ? "#0071E3" : STATUS.bad,
        },
      },
      {
        type: "bar",
        stack: "w",
        data: down,
        barMaxWidth: 48,
        itemStyle: { borderRadius: 3, color: STATUS.good },
      },
    ],
  };
  // Month by month: spend with its tokens and blended price, for the trend behind the bridge.
  const firstDay = data.spend.map((r) => r.d).sort()[0] ?? "";
  const partial = (m: string) => firstDay > m && firstDay.slice(0, 7) === m.slice(0, 7);
  const trend = months.map((m) => {
    const r = rows.filter((x) => x.month === m);
    const usd_ = r.reduce((s, x) => s + x.usd, 0),
      tok = r.reduce((s, x) => s + x.tokens, 0);
    return { m, usd: usd_, tok, price: tok ? (usd_ / tok) * 1e6 : null };
  });
  const trendChart = {
    tooltip: { trigger: "axis" },
    legend: { top: 0 },
    grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
    xAxis: {
      type: "category",
      data: trend.map((t) => `${monthLabel(t.m)}${partial(t.m) ? " (partial)" : ""}`),
    },
    yAxis: [
      { type: "value", axisLabel: { formatter: (v: number) => usd(v) } },
      { type: "value", splitLine: { show: false }, axisLabel: { formatter: (v: number) => num(v) } },
      { type: "value", show: false },
    ],
    series: [
      {
        name: "Spend",
        type: "bar",
        data: trend.map((t) => t.usd),
        color: "#0071E3",
        barMaxWidth: 36,
        tooltip: { valueFormatter: (v: number) => usd(v) },
      },
      {
        name: "Tokens",
        type: "line",
        showSymbol: true,
        symbolSize: 6,
        yAxisIndex: 1,
        data: trend.map((t) => t.tok),
        color: "#FF9500",
        tooltip: { valueFormatter: (v: number) => num(v) },
      },
      {
        name: "$ / 1M tokens",
        type: "line",
        showSymbol: true,
        symbolSize: 6,
        yAxisIndex: 2,
        data: trend.map((t) => t.price),
        color: "#34C759",
        lineStyle: { type: "dashed" },
        tooltip: { valueFormatter: (v: number | null) => perM(v) },
      },
    ],
  };
  const movers = [...these]
    .sort((a, b) => Math.abs(b.usd - b.prevUsd) - Math.abs(a.usd - a.prevUsd))
    .slice(0, 15);

  return (
    <div className="grid gap-4">
      <Card
        title="Why did spend change?"
        subtitle="Exact month-over-month bridge from gold.spend_monthly: the bars add up to the change"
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
        <p className="mb-3 text-sm font-medium text-foreground">
          {verdict(d)}
          {partialNote(month, latest) && (
            <span className="ml-1 font-normal text-muted-foreground">{partialNote(month, latest)}</span>
          )}
        </p>
        {these.length ? (
          <EChart option={waterfall} height={320} label="Spend bridge from previous month to this month" />
        ) : (
          <Empty>No monthly data for this slice</Empty>
        )}
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted-foreground md:grid-cols-3">
          <div>
            <dt className="inline font-medium text-foreground">Volume</dt>{" "}
            <dd className="inline">more or fewer tokens at last month's blended price</dd>
          </div>
          <div>
            <dt className="inline font-medium text-foreground">Mix</dt>{" "}
            <dd className="inline">the same work moved between cheaper and pricier models</dd>
          </div>
          <div>
            <dt className="inline font-medium text-foreground">Price</dt>{" "}
            <dd className="inline">the same model cost more or less per token</dd>
          </div>
          <div>
            <dt className="inline font-medium text-foreground">New / Stopped</dt>{" "}
            <dd className="inline">model-channel-app combinations that started or ended</dd>
          </div>
        </dl>
      </Card>
      <Card title="Monthly trend" subtitle="Spend against tokens and blended price" id="dr-trend">
        {trend.length ? (
          <EChart option={trendChart} height={280} label="Monthly spend, tokens and price" />
        ) : (
          <Empty>No months</Empty>
        )}
      </Card>
      <Card
        title={`Biggest movers in ${monthLabel(month)}`}
        subtitle="Per channel × team env × app × model, against the previous month"
        id="dr-movers"
      >
        <div
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
          tabIndex={0}
          className="overflow-x-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full">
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
              </tr>
            </thead>
            <tbody>
              {movers.map((r) => {
                const drv = driverOf(r);
                return (
                  <tr key={`${r.channel}|${r.teamEnv}|${r.app}|${r.model}`}>
                    <Td strong>{r.appName}</Td>
                    <Td>{r.model}</Td>
                    <Td>{channelLabel(r.channel)}</Td>
                    <Td right>{usd(r.prevUsd)}</Td>
                    <Td right>{usd(r.usd)}</Td>
                    <Td right>{usd(r.volume)}</Td>
                    <Td right>{usd(r.price)}</Td>
                    <Td>
                      <Badge
                        tone={
                          drv === "new"
                            ? "info"
                            : drv === "stopped"
                              ? "neutral"
                              : drv === "price"
                                ? "warn"
                                : "good"
                        }
                      >
                        {drv}
                      </Badge>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {movers.length === 0 && <Empty>No movers</Empty>}
        </div>
      </Card>
    </div>
  );
}

/** The running month is compared with a whole one: say so, or a falling bar reads as a real drop. */
function partialNote(month: string, latest: string): string | null {
  if (latest.slice(0, 7) !== month.slice(0, 7)) return null;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Number(latest.slice(8, 10));
  return day < daysInMonth
    ? `Month to date: ${day} of ${daysInMonth} days, against all of last month.`
    : null;
}
