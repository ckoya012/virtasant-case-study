"use client";

import { change, group, slice, sum } from "@/lib/cube";
import { CHART_KINDS } from "@/lib/filters";
import { ago, channelLabel, localClock, localDayZone, pct, perM, signedPct, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { Card, ChartPicker, DataTable, Empty, Kpi, KpiRow, Select, Td, Th } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, PALETTE } from "../echart";
import { dimLabel, GROUPS, series, stackedOption, tokensOf } from "./common";

const OWNED = (a: string) => a !== "unattributed" && a !== "team-scope";

export function OverviewView({ data, filters, win, cmp, latest, set }: ViewProps) {
  const clock = useNow();
  const spend = slice(data.spend, win, filters.dims);
  const spend0 = slice(data.spend, cmp, filters.dims);
  const usage = slice(data.usage, win, filters.dims);
  const usage0 = slice(data.usage, cmp, filters.dims);
  const total = sum(spend, (r) => r.usd);
  const total0 = sum(spend0, (r) => r.usd);
  const list = sum(spend, (r) => r.listUsd);
  const tokens = tokensOf(spend, usage);
  const tokens0 = tokensOf(spend0, usage0);
  const blended = tokens ? (total / tokens) * 1e6 : null;
  const blended0 = tokens0 ? (total0 / tokens0) * 1e6 : null;
  const owned = sum(
    spend.filter((r) => OWNED(r.attribution)),
    (r) => r.usd,
  );
  const month = `${latest.slice(0, 7)}-01`;
  const budgets = data.budget.filter((b) => b.month === month && b.budget > 0);
  const forecast = sum(budgets, (b) => b.forecast);
  const budget = sum(budgets, (b) => b.budget);
  const freshest = data.health
    .filter((h) => h.kind === "data")
    .map((h) => h.lastAt)
    .filter(Boolean)
    .sort()
    .at(-1);

  const by = filters.group;
  const trendKind = filters.charts["ov-trend"] ?? "bar";
  const s = series(
    spend,
    win,
    filters.grain,
    (r) => dimLabel(by, r),
    (r) => r.usd,
  );

  const tree = new Map<string, Map<string, Map<string, number>>>();
  for (const r of spend) {
    const d = tree.get(r.department) ?? new Map();
    const t = d.get(r.team) ?? new Map();
    t.set(r.appName, (t.get(r.appName) ?? 0) + r.usd);
    d.set(r.team, t);
    tree.set(r.department, d);
  }
  const treemap = {
    tooltip: {
      formatter: (p: { treePathInfo: { name: string }[]; value: number }) =>
        `${p.treePathInfo
          .map((x) => x.name)
          .filter(Boolean)
          .join(" › ")}<br/><b>${usd(p.value)}</b> · ${pct(p.value / (total || 1))}`,
    },
    series: [
      {
        type: "treemap",
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        label: {
          // A tile under ~4% of spend can't hold its name and amount: no label (hover shows it)
          // rather than a truncated one, which could misstate the amount.
          formatter: (p: { name: string; value: number }) =>
            p.value / (total || 1) < 0.04 ? "" : `${p.name}\n${usd(p.value)}`,
          overflow: "truncate",
          fontSize: 11,
          color: "#fff",
        },
        upperLabel: { show: true, height: 20, color: "#fff", fontSize: 11, fontWeight: 600 },
        levels: [
          { itemStyle: { gapWidth: 3 }, upperLabel: { show: false } },
          { itemStyle: { gapWidth: 2, borderColor: "#fff", borderWidth: 1 } },
          // Vary alpha, not saturation: saturation turns a lone leaf into an alarm-red block.
          { colorAlpha: [0.7, 1] },
        ],
        data: [...tree.entries()].map(([dep, teams], i) => ({
          name: dep,
          itemStyle: { color: PALETTE[i % PALETTE.length] },
          children: [...teams.entries()].map(([team, apps]) => ({
            name: team,
            children: [...apps.entries()].map(([a, v]) => ({ name: a, value: v })),
          })),
        })),
      },
    ],
  };
  const byType = group(spend, (r) => `${r.channelType}|${r.channel}`, { usd: (r) => r.usd });
  // Cloud vs direct as a nested donut: the inner ring is how the money is bought, the outer ring
  // the channels, labelled outside with leader lines so no label has to fit inside a thin arc.
  const types = ["direct", "cloud"] as const;
  const typeColor = { direct: "#0071E3", cloud: "#30B0C7" };
  const channelColor = {
    direct: ["#3D8EF0", "#7FB4F5"],
    cloud: ["#5EC4D6", "#8FD6E3", "#B8E6EE", "#2A9BB0"],
  };
  const outer = types.flatMap((type) =>
    [...byType.entries()]
      .filter(([k]) => k.startsWith(`${type}|`))
      .sort((a, b) => b[1].usd - a[1].usd)
      .map(([k, v], i) => ({
        name: channelLabel(k.split("|")[1] ?? ""),
        value: v.usd,
        itemStyle: { color: channelColor[type][i % channelColor[type].length] },
      })),
  );
  const inner = types.map((type) => ({
    name: type === "cloud" ? "Through cloud" : "Direct vendor",
    value: sum(
      [...byType.entries()].filter(([k]) => k.startsWith(`${type}|`)),
      ([, v]) => v.usd,
    ),
    itemStyle: { color: typeColor[type] },
  }));
  const donutTip = {
    formatter: (p: { name: string; value: number }) =>
      `${p.name}<br/><b>${usd(p.value)}</b> · ${pct(p.value / (total || 1))}`,
  };
  const outerTotal = sum(outer, (o) => o.value) || 1;
  const share = new Map(outer.map((o) => [o.name, o.value / outerTotal]));
  const donut = {
    tooltip: donutTip,
    legend: {
      top: 0,
      data: outer.map((o) => o.name),
      formatter: (name: string) => `${name}  ${pct(share.get(name) ?? 0)}`,
    },
    series: [
      {
        type: "pie",
        radius: ["0%", "36%"],
        silent: false,
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        label: {
          position: "inside",
          formatter: (p: { name: string; percent: number }) =>
            `${p.name.replace("Through cloud", "Cloud").replace("Direct vendor", "Direct")}\n${Math.round(p.percent)}%`,
          color: "#fff",
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 15,
        },
        data: inner,
      },
      {
        type: "pie",
        radius: ["44%", "64%"],
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        label: { show: false }, // named in the legend, with each channel's share
        data: outer,
      },
    ],
  };

  const now = group(spend, (r) => dimLabel(by, r), { usd: (r) => r.usd });
  const before = group(spend0, (r) => dimLabel(by, r), { usd: (r) => r.usd });
  const movers = [...new Set([...now.keys(), ...before.keys()])]
    .map((k) => ({ k, a: before.get(k)?.usd ?? 0, b: now.get(k)?.usd ?? 0 }))
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
    .slice(0, 6);

  return (
    <div className="grid gap-4">
      <KpiRow>
        <Kpi
          label="AI spend (billed)"
          value={usd(total)}
          delta={change(total, total0)}
          hint={`vs ${usd(total0)}`}
        />
        <Kpi
          label="Forecast vs budget"
          value={budget ? pct(forecast / budget, 0) : "—"}
          tone={!budget ? "neutral" : forecast > budget ? "bad" : forecast > 0.8 * budget ? "warn" : "good"}
          hint={budget ? `${usd(forecast)} of ${usd(budget)} this month` : "no budgets this month"}
        />
        <Kpi
          label="Tokens"
          value={new Intl.NumberFormat("en-US", { notation: "compact" }).format(tokens)}
          delta={change(tokens, tokens0)}
        />
        <Kpi
          label="Blended $ / 1M tokens"
          value={perM(blended)}
          delta={change(blended, blended0)}
          goodWhenDown
          info="Billed spend divided by tokens: the price for the same work"
        />
        <Kpi
          label="Attributed to an app"
          value={pct(total ? owned / total : null)}
          tone={total && owned / total < 0.9 ? "warn" : "good"}
          hint={`${usd(total - owned)} team-only or unowned`}
        />
        <Kpi
          label="Discount vs list"
          value={usd(list - total)}
          hint={list ? `${pct((list - total) / list)} of list price` : undefined}
          info="Free tiers, credits and complimentary tokens"
        />
        <Kpi
          label="Data freshness"
          value={freshest && clock ? localClock(freshest) : "—"}
          hint={freshest && clock ? `${localDayZone(freshest)} · ${ago(freshest, clock)}` : undefined}
          info="When the latest provider data landed, in your time zone"
        />
      </KpiRow>

      <Card
        title="Spend over time"
        subtitle={`Billed USD by ${DIMENSIONS[by].toLowerCase()}`}
        id="ov-trend"
        actions={
          <>
            <ChartPicker value={trendKind} onChange={(v) => set("chart-ov-trend", v === "bar" ? null : v)} />
            <Select<Dimension>
              label="Group by"
              value={by}
              options={Object.fromEntries(GROUPS.map((g) => [g, DIMENSIONS[g]])) as Record<Dimension, string>}
              onChange={(v) => set("group", v === "channel" ? null : v)}
            />
          </>
        }
      >
        {spend.length ? (
          <EChart
            option={stackedOption(s, usd, trendKind)}
            height={320}
            label={`Spend over time by ${DIMENSIONS[by]}, ${CHART_KINDS[trendKind].toLowerCase()}`}
          />
        ) : (
          <Empty>No spend in this slice</Empty>
        )}
      </Card>

      <div className="grid items-start gap-4 xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title="Where it goes"
          subtitle="Department › team › app · click to filter"
          id="ov-tree"
        >
          {spend.length ? (
            <EChart
              option={treemap}
              height={340}
              label="Spend by department, team and app"
              onClick={(p) => {
                const n = p.name ?? "";
                if (data.spend.some((r) => r.team === n)) set("team", n);
                else if (data.spend.some((r) => r.department === n)) set("department", n);
                else {
                  const a = data.spend.find((r) => r.appName === n)?.app;
                  if (a) set("app", a);
                }
              }}
            />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
        <Card
          className="xl:col-span-2"
          title="Cloud vs direct"
          subtitle="Which channel the money flows through"
          id="ov-sun"
        >
          {spend.length ? (
            <EChart option={donut} height={340} label="Spend by channel type and channel" />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
      </div>

      <Card
        title={`Biggest movers by ${DIMENSIONS[by].toLowerCase()}`}
        subtitle={`${win[0]} → ${win[1]} vs ${cmp[0]} → ${cmp[1]}`}
        id="ov-movers"
      >
        <DataTable>
          <thead>
            <tr>
              <Th>{DIMENSIONS[by]}</Th>
              <Th right>Before</Th>
              <Th right>Now</Th>
              <Th right>Change</Th>
              <Th right>%</Th>
            </tr>
          </thead>
          <tbody>
            {movers.map((m) => (
              <tr key={m.k}>
                <Td strong>{m.k}</Td>
                <Td right>{usd(m.a)}</Td>
                <Td right>{usd(m.b)}</Td>
                <Td right>
                  <span className={m.b - m.a > 0 ? "text-bad" : "text-good"}>{usd(m.b - m.a)}</span>
                </Td>
                <Td right>{m.a ? signedPct(m.b / m.a - 1) : "new"}</Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        {movers.length === 0 && <Empty>Nothing to compare</Empty>}
      </Card>
    </div>
  );
}
