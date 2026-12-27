"use client";

import { change, group, slice, sum } from "@/lib/cube";
import { CHART_KINDS } from "@/lib/filters";
import { channelLabel, pct, perM, signedPct, signedUsd, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension } from "@/lib/types";
import {
  Brand,
  Card,
  ChartPicker,
  ClickRow,
  DataTable,
  Empty,
  Kpi,
  KpiRow,
  Select,
  Td,
  Th,
  ThAction,
} from "../blocks";
import type { ViewProps } from "../dashboard";
import { CHANNEL_COLOR, EChart, OTHER, PALETTE, STONE, SURFACE } from "../echart";
import { dimLabel, dimValue, GROUPS, series, stackedOption, textOn, tokensOf } from "./common";

const OWNED = (a: string) => a !== "unattributed" && a !== "team-scope";

export function OverviewView({ data, filters, win, cmp, latest, set, pick }: ViewProps) {
  const spend = slice(data.spend, win, filters.dims);
  const spend0 = slice(data.spend, cmp, filters.dims);
  const usage = slice(data.usage, win, filters.dims);
  const usage0 = slice(data.usage, cmp, filters.dims);
  const total = sum(spend, (r) => r.usd);
  const total0 = sum(spend0, (r) => r.usd);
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
  const departments = [...tree.entries()]
    .map(([name, teams]) => {
      const apps = [...teams.values()].flatMap((t) => [...t.values()]);
      return { name, teams, value: apps.reduce((a, v) => a + v, 0) };
    })
    .sort((a, b) => b.value - a.value);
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
            p.value / (total || 1) < 0.04 ? "" : `{name|${p.name}}\n${usd(p.value)}`,
          position: "insideTopLeft",
          padding: [6, 6],
          overflow: "truncate",
          fontSize: 13,
          lineHeight: 18,
          rich: { name: { fontSize: 13, fontWeight: 600, lineHeight: 18 } },
        },
        // One level of headings: the department, in ink over its own tiles.
        levels: [
          { itemStyle: { borderWidth: 0, gapWidth: 8 } },
          {
            itemStyle: { borderWidth: 0, gapWidth: 2, borderColor: SURFACE },
            upperLabel: {
              show: true,
              height: 24,
              padding: 0,
              color: STONE.text,
              fontSize: 13,
              formatter: (p: { name: string; value: number }) =>
                p.value / (total || 1) < 0.04 ? "" : p.name,
            },
          },
          { itemStyle: { borderWidth: 0, gapWidth: 2, borderColor: SURFACE } },
        ],
        data: departments.map((d, i) => {
          const fill = PALETTE[i % PALETTE.length] as string;
          return {
            name: d.name,
            itemStyle: { color: fill },
            children: [...d.teams.entries()].map(([team, apps]) => ({
              name: team,
              children: [...apps.entries()].map(([name, value]) => ({
                name,
                value,
                label: { color: textOn(fill) },
              })),
            })),
          };
        }),
      },
    ],
  };
  const byChannel = [
    ...group(spend, (r) => `${r.channelType}|${r.channel}`, { usd: (r) => r.usd }).entries(),
  ].sort((a, b) => b[1].usd - a[1].usd);
  /** How the money is bought: direct from a vendor or through a cloud, each split into its channels. */
  const bought = (["direct", "cloud"] as const)
    .map((type) => {
      const channels = byChannel
        .filter(([k]) => k.startsWith(`${type}|`))
        .map(([k, v]) => ({ channel: k.split("|")[1] ?? "", usd: v.usd }));
      return {
        name: type === "cloud" ? "Through a cloud" : "Direct from the vendor",
        channels,
        usd: sum(channels, (c) => c.usd),
      };
    })
    .filter((t) => t.usd > 0);

  const now = group(spend, (r) => dimLabel(by, r), { usd: (r) => r.usd });
  const before = group(spend0, (r) => dimLabel(by, r), { usd: (r) => r.usd });
  const rawOf = new Map([...spend, ...spend0].map((r) => [dimLabel(by, r), dimValue(by, r)]));
  const movers = [...new Set([...now.keys(), ...before.keys()])]
    .map((k) => ({ k, a: before.get(k)?.usd ?? 0, b: now.get(k)?.usd ?? 0 }))
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
    .slice(0, 6);

  return (
    <div className="view">
      <KpiRow>
        <Kpi
          label="AI spend (billed)"
          value={usd(total)}
          delta={change(total, total0)}
          goodWhenDown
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
          label="$ per 1M tokens"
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
      </KpiRow>

      <Card
        title="Spend over time"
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
            height={340}
            label={`Spend over time by ${DIMENSIONS[by]}, ${CHART_KINDS[trendKind].toLowerCase()}`}
          />
        ) : (
          <Empty>No spend</Empty>
        )}
      </Card>

      <div className="view-pair xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Spend by team and app" id="ov-tree">
          {spend.length ? (
            <EChart
              option={treemap}
              height={340}
              label="Spend by department, team and app"
              onClick={(p) => {
                // The tile's level comes from its path (root › department › team › app), not its
                // name: an app and a team can share one ("search").
                const [, dept, team, app] = (p.treePathInfo ?? []).map((x) => x.name);
                if (app) {
                  const id = data.spend.find((r) => r.appName === app && r.team === team)?.app;
                  if (id) pick({ app: id });
                } else if (team) pick({ team });
                else if (dept) pick({ department: dept });
              }}
            />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
        <Card className="xl:col-span-2" title="Direct and cloud spend" id="ov-sun">
          {spend.length ? (
            <BoughtThrough
              groups={bought}
              total={total || 1}
              onPick={(channel) => pick({ channel })}
              picked={filters.dims.channel ?? []}
            />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
      </div>

      <Card title={`Largest changes by ${DIMENSIONS[by].toLowerCase()}`} id="ov-movers">
        <DataTable>
          <thead>
            <tr>
              <Th>{DIMENSIONS[by]}</Th>
              <Th right>Before</Th>
              <Th right>Now</Th>
              <Th right>Change</Th>
              <Th right>%</Th>
              <ThAction />
            </tr>
          </thead>
          <tbody>
            {movers.map((m) => (
              <ClickRow
                key={m.k}
                onSelect={() => pick({ [by]: rawOf.get(m.k) ?? m.k })}
                label={`Filter to ${m.k}`}
              >
                <Td strong>
                  <Brand name={m.k} />
                </Td>
                <Td right>{usd(m.a)}</Td>
                <Td right>{usd(m.b)}</Td>
                <Td right>
                  <span className={m.b - m.a > 0 ? "text-bad" : "text-good"}>{signedUsd(m.b - m.a)}</span>
                </Td>
                <Td right>{m.a ? signedPct(m.b / m.a - 1) : "new"}</Td>
              </ClickRow>
            ))}
          </tbody>
        </DataTable>
        {movers.length === 0 && <Empty>Nothing to compare</Empty>}
      </Card>
    </div>
  );
}

/** One bar of all spend cut into channels, then each channel with its amount and share, grouped by how it is bought. */
function BoughtThrough({
  groups,
  total,
  picked,
  onPick,
}: {
  groups: { name: string; usd: number; channels: { channel: string; usd: number }[] }[];
  total: number;
  picked: string[];
  onPick: (channel: string) => void;
}) {
  const color = (channel: string) => CHANNEL_COLOR[channel] ?? OTHER;
  return (
    <div className="flex flex-col gap-6">
      <div aria-hidden className="flex h-10 gap-0.5 overflow-hidden rounded-lg">
        {groups
          .flatMap((g) => g.channels)
          .map((c) => (
            <span
              key={c.channel}
              title={`${channelLabel(c.channel)}: ${usd(c.usd)}, ${pct(c.usd / total)}`}
              style={{ width: `${(c.usd / total) * 100}%`, background: color(c.channel) }}
            />
          ))}
      </div>
      {groups.map((g) => (
        <div key={g.name}>
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-2 text-[14px] font-semibold">
            <span>{g.name}</span>
            <span className="tabular-nums">{pct(g.usd / total, 0)}</span>
          </div>
          <ul>
            {g.channels.map((c) => (
              <li key={c.channel}>
                <button
                  type="button"
                  onClick={() => onPick(c.channel)}
                  aria-pressed={picked.length === 1 && picked[0] === c.channel}
                  className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-lg px-3 py-2 text-left text-[14px] outline-none hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    aria-hidden
                    className="size-2.5 rounded-[3px]"
                    style={{ background: color(c.channel) }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="sr-only">Filter to </span>
                    <Brand name={c.channel}>{channelLabel(c.channel)}</Brand>
                  </span>{" "}
                  <span className="tabular-nums">{usd(c.usd)}</span>{" "}
                  <span className="w-12 text-right text-muted-foreground tabular-nums">
                    {pct(c.usd / total)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
