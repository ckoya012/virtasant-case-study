"use client";

import { ChevronRight } from "lucide-react";
import { group, slice, sum } from "@/lib/cube";
import { bucket, buckets } from "@/lib/filters";
import { channelLabel, pct, usd, usdTick } from "@/lib/format";
import type { SpendRow } from "@/lib/types";
import { Brand, Card, ClickRow, DataTable, Empty, Kpi, KpiRow, Td, Th, ThAction } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, INK, STATUS } from "../echart";
import { prices, savings, timeAxis } from "./common";

const CATEGORIES = {
  unowned: {
    name: "No owner",
    tone: "bad",
    color: STATUS.bad,
    test: (r: SpendRow) => r.attribution === "unattributed",
    why: "Nothing ties it to a team.",
  },
  teamOnly: {
    name: "Team, no app",
    tone: "warn",
    color: STATUS.warn,
    test: (r: SpendRow) => r.attribution === "team-scope",
    why: "Billed to a team but no app (e.g. a shared profile called directly).",
  },
  retired: {
    name: "Retired key",
    tone: "warn",
    color: STATUS.info,
    test: (r: SpendRow) => r.retired,
    why: "A key past its end date is still spending.",
  },
  nonProd: {
    name: "Non-prod",
    tone: "info",
    color: STATUS.neutral,
    test: (r: SpendRow) => r.env !== "prod" && r.env !== "(none)",
    why: "Dev and test environments.",
  },
} as const;
type Cat = keyof typeof CATEGORIES;
const CATS = Object.keys(CATEGORIES) as Cat[];

export function WasteView({ data, filters, win, pick }: ViewProps) {
  const spend = slice(data.spend, win, filters.dims);
  const usage = slice(data.usage, win, filters.dims);
  const total = sum(spend, (r) => r.usd);
  const flagged = spend.filter((r) => CATS.some((c) => CATEGORIES[c].test(r)));
  const wasteTotal = sum(flagged, (r) => r.usd);
  const primary = (r: SpendRow) => CATS.find((c) => CATEGORIES[c].test(r));
  const x = buckets(win, filters.grain);
  const idx = new Map(x.map((b, i) => [b, i]));
  const trend = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => usd(v) },
    legend: { top: 0 },
    grid: { left: 0, right: 0, top: 32, bottom: 0, containLabel: true },
    xAxis: timeAxis(x, filters.grain),
    yAxis: { type: "value", axisLabel: { formatter: usdTick } },
    series: CATS.map((c) => {
      const v = new Array<number>(x.length).fill(0);
      for (const r of flagged)
        if (primary(r) === c) {
          const i = idx.get(bucket(r.d, filters.grain));
          if (i !== undefined) v[i] = (v[i] ?? 0) + r.usd;
        }
      return {
        name: CATEGORIES[c].name,
        type: "bar",
        stack: "w",
        barMaxWidth: 26,
        color: CATEGORIES[c].color,
        data: v,
      };
    }),
  };
  const cache = [
    ...group(usage, (r) => r.appName, { input: (r) => r.input, cached: (r) => r.cached }).entries(),
  ]
    .filter(([a, v]) => v.input + v.cached > 0 && !a.startsWith("("))
    .map(([app, v]) => ({ app, hit: v.cached / (v.input + v.cached) }))
    .sort((a, b) => a.hit - b.hit);
  const cacheChart = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => pct(v) },
    grid: { left: 0, right: 40, top: 0, bottom: 0, containLabel: true },
    xAxis: { type: "value", max: 1, show: false },
    yAxis: { type: "category", data: cache.map((c) => c.app) },
    series: [
      {
        type: "bar",
        barMaxWidth: 12,
        label: {
          show: true,
          position: "right",
          formatter: (p: { value: number }) => pct(p.value, 0),
          fontSize: 12,
          color: INK,
        },
        data: cache.map((c) => ({
          value: c.hit,
          itemStyle: { color: c.hit < 0.1 ? STATUS.bad : c.hit < 0.25 ? STATUS.warn : INK },
        })),
      },
    ],
  };
  const items = [
    ...group(
      flagged,
      (r) => [r.teamEnv, r.appName, r.channel, r.model, r.attribution, r.retired, r.env].join("|"),
      { usd: (r) => r.usd },
    ).entries(),
  ]
    .filter(([, v]) => v.usd >= 0.005) // a $0 line is nothing to act on
    .sort((a, b) => b[1].usd - a[1].usd)
    .slice(0, 20);
  const appIdOf = new Map(spend.map((r) => [r.appName, r.app]));
  const opportunities = savings(prices(slice(data.unit, win, filters.dims))).filter((s) => s.save > 0);

  return (
    <div className="view">
      <KpiRow>
        <Kpi
          label="Flagged spend"
          value={usd(wasteTotal)}
          tone={wasteTotal ? "warn" : "good"}
          hint={`${pct(total ? wasteTotal / total : null)} of spend`}
          info="Spend with no owner, on a team but no app, through a retired key, or in non-production"
        />
        {/* Only the categories that hold spend: a $0 category is not something to look at. */}
        {CATS.map((c) => ({ c, v: sum(spend.filter(CATEGORIES[c].test), (r) => r.usd) }))
          .filter(({ v }) => v >= 0.005)
          .map(({ c, v }) => (
            <Kpi
              key={c}
              label={CATEGORIES[c].name}
              value={usd(v)}
              tone={c === "unowned" ? "bad" : "warn"}
              info={CATEGORIES[c].why}
            />
          ))}
      </KpiRow>
      <div className="view-pair xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Flagged spend over time" id="wa-trend">
          {flagged.length ? (
            <EChart option={trend} height={300} label="Waste categories over time" />
          ) : (
            <Empty>Nothing flagged</Empty>
          )}
        </Card>
        <Card className="xl:col-span-2" title="Prompt caching" subtitle="Red under 10%" id="wa-cache">
          {cache.length ? (
            <EChart
              option={cacheChart}
              height={Math.max(200, cache.length * 24)}
              label="Cache hit rate by app"
              onClick={(p) => {
                const a = data.spend.find((r) => r.appName === p.name)?.app;
                if (a) pick({ app: a });
              }}
            />
          ) : (
            <Empty>No cache data</Empty>
          )}
        </Card>
      </div>
      <div className="view-pair xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Flagged lines" id="wa-items">
          <DataTable className="max-h-96">
            <thead>
              <tr>
                <Th>Team env</Th>
                <Th>App</Th>
                <Th>Channel · model</Th>
                <Th>Signals</Th>
                <Th right>Spend</Th>
                <ThAction />
              </tr>
            </thead>
            <tbody>
              {items.map(([k, v]) => {
                const [teamEnv, app, channel = "", model, attribution, retired, env] = k.split("|");
                const row = { attribution, retired: retired === "true", env } as SpendRow;
                return (
                  <ClickRow
                    key={k}
                    onSelect={() => pick({ teamEnv: teamEnv || null, app: appIdOf.get(app ?? "") || null })}
                    label={`Filter to ${teamEnv} ${app}`}
                  >
                    <Td strong>{teamEnv}</Td>
                    <Td>{app}</Td>
                    <Td>
                      <Brand name={channel}>
                        {channelLabel(channel)} · {model}
                      </Brand>
                    </Td>
                    <Td>
                      {CATS.filter((c) => CATEGORIES[c].test(row))
                        .map((c) => CATEGORIES[c].name)
                        .join(" · ")}
                    </Td>
                    <Td right strong>
                      {usd(v.usd)}
                    </Td>
                  </ClickRow>
                );
              })}
            </tbody>
          </DataTable>
          {items.length === 0 && <Empty>Nothing to flag</Empty>}
        </Card>
        <Card className="xl:col-span-2" title="Cheaper channels" id="wa-save">
          {opportunities.length === 0 && <Empty>No cheaper channel for the models used here</Empty>}
          <ul className="-mx-3">
            {opportunities.map((s) => (
              <li key={s.model}>
                <button
                  type="button"
                  onClick={() => pick({ model: s.model })}
                  className="group/row flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-[14px] outline-none hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{s.model}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      on <Brand name={s.best.channel}>{channelLabel(s.best.channel)}</Brand>
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold text-good tabular-nums">Save {usd(s.save)}</span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground group-hover/row:text-foreground"
                    aria-hidden
                  />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
