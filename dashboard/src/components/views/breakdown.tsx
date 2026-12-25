"use client";

import { useSearchParams } from "next/navigation";
import { group, slice, sum } from "@/lib/cube";
import { monthStart } from "@/lib/filters";
import { channelLabel, monthLabel, pct, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension } from "@/lib/types";
import { Card, Empty, Select, Td, Th } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, PALETTE } from "../echart";
import { dimLabel, GROUPS } from "./common";

const COLS = { none: "—", month: "Month", channelType: "Channel type", env: "Env" } as const;
type Col = keyof typeof COLS;
const MEASURES = { usd: "Billed spend", list: "List spend", share: "Share of spend" } as const;
type Measure = keyof typeof MEASURES;

export function BreakdownView({ data, filters, win, set }: ViewProps) {
  const spend = slice(data.spend, win, filters.dims);
  const total = sum(spend, (r) => r.usd);
  const rowDim = filters.group;
  const params = useSearchParams();
  const col = (params.get("col") ?? "month") as Col;
  const measure = (params.get("measure") ?? "usd") as Measure;
  const colKey = (r: (typeof spend)[number]) =>
    col === "none" ? "Total" : col === "month" ? r.month : String(r[col]);
  const cols = col === "none" ? ["Total"] : [...new Set(spend.map(colKey))].sort();
  const cells = group(spend, (r) => `${dimLabel(rowDim, r)}|${colKey(r)}`, {
    usd: (r) => r.usd,
    list: (r) => r.listUsd,
  });
  const rows = group(spend, (r) => dimLabel(rowDim, r), { usd: (r) => r.usd, list: (r) => r.listUsd });
  const sorted = [...rows.entries()].sort((a, b) => b[1].usd - a[1].usd);
  const value = (c: { usd: number; list: number } | undefined) =>
    !c ? null : measure === "usd" ? c.usd : measure === "list" ? c.list : total ? c.usd / total : null;
  const fmt = (v: number | null) => (v === null ? "—" : measure === "share" ? pct(v) : usd(v));
  const max = Math.max(...sorted.map(([, v]) => v.usd), 1e-12);

  const months = [...new Set(spend.map((r) => r.month))].sort();
  const ccs = [...group(spend, (r) => r.costCenter, { usd: (r) => r.usd }).entries()]
    .sort((a, b) => b[1].usd - a[1].usd)
    .map(([k]) => k);
  const ccMonth = group(spend, (r) => `${r.costCenter}|${r.month}`, { usd: (r) => r.usd });
  const ccChart = {
    tooltip: { trigger: "axis", valueFormatter: (v: number) => usd(v) },
    legend: { top: 0, type: "scroll" },
    grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: months.map(monthLabel) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => usd(v) } },
    series: ccs.slice(0, 10).map((cc, i) => ({
      name: cc,
      type: "bar",
      stack: "s",
      barMaxWidth: 40,
      color: PALETTE[i % PALETTE.length],
      data: months.map((m) => ccMonth.get(`${cc}|${m}`)?.usd ?? 0),
    })),
  };
  const fams = [...group(spend, (r) => r.family, { usd: (r) => r.usd }).entries()]
    .sort((a, b) => b[1].usd - a[1].usd)
    .slice(0, 12)
    .map(([k]) => k);
  const chans = [...new Set(spend.map((r) => r.channel))];
  const famChan = group(spend, (r) => `${r.family}|${r.channel}`, { usd: (r) => r.usd });
  const famChart = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => usd(v) },
    legend: { top: 0 },
    grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
    xAxis: { type: "value", axisLabel: { formatter: (v: number) => usd(v) } },
    yAxis: { type: "category", data: [...fams].reverse() },
    series: chans.map((c, i) => ({
      name: channelLabel(c),
      type: "bar",
      stack: "s",
      color: PALETTE[i % PALETTE.length],
      data: [...fams].reverse().map((f) => famChan.get(`${f}|${c}`)?.usd ?? 0),
    })),
  };

  const replaceParam = (k: string, v: string) => set(k, v);
  return (
    <div className="grid gap-4">
      <Card
        title="Spend by dimension"
        subtitle={`${spend.length} gold rows · total ${usd(total)}`}
        id="bd-pivot"
        actions={
          <div className="flex flex-wrap gap-3">
            <Select<Dimension>
              label="Rows"
              value={rowDim}
              options={Object.fromEntries(GROUPS.map((g) => [g, DIMENSIONS[g]])) as Record<Dimension, string>}
              onChange={(v) => set("group", v)}
            />
            <Select<Col>
              label="Columns"
              value={col}
              options={COLS}
              onChange={(v) => replaceParam("col", v)}
            />
            <Select<Measure>
              label="Measure"
              value={measure}
              options={MEASURES}
              onChange={(v) => replaceParam("measure", v)}
            />
          </div>
        }
      >
        <div
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
          tabIndex={0}
          className="max-h-[480px] overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full">
            <thead className="sticky top-0 z-10 bg-card">
              <tr>
                <Th>{DIMENSIONS[rowDim]}</Th>
                {cols.map((c) => (
                  <Th key={c} right>
                    {col === "month" ? monthLabel(c) : c}
                  </Th>
                ))}
                {col !== "none" && <Th right>Total</Th>}
              </tr>
            </thead>
            <tbody>
              {sorted.map(([k, tot]) => (
                <tr key={k} className="hover:bg-muted/50">
                  <td className="relative border-b border-border py-1.5 pr-4 text-sm font-medium text-foreground">
                    <span
                      aria-hidden
                      className="absolute inset-y-1 left-0 rounded bg-chart-1/15"
                      style={{ width: `${(tot.usd / max) * 100}%` }}
                    />
                    <span className="relative">{k}</span>
                  </td>
                  {cols.map((c) => (
                    <Td key={c} right>
                      {fmt(value(cells.get(`${k}|${c}`)))}
                    </Td>
                  ))}
                  {col !== "none" && (
                    <Td right strong>
                      {fmt(value(tot))}
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {sorted.length === 0 && <Empty>No spend in this slice</Empty>}
        </div>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Spend by cost center" subtitle="Monthly, stacked · for finance" id="bd-cc">
          {months.length ? (
            <EChart option={ccChart} height={300} label="Monthly spend by cost center" />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
        <Card
          title="Model families by channel"
          subtitle="The same family bought through different channels"
          id="bd-fam"
        >
          {fams.length ? (
            <EChart
              option={famChart}
              height={300}
              label="Spend by model family and channel"
              onClick={(p) => p.name && set("family", p.name)}
            />
          ) : (
            <Empty>No spend</Empty>
          )}
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Months are calendar months in UTC;{" "}
        {monthStart(win[0]) !== win[0] && "the first month in the range is partial."}
      </p>
    </div>
  );
}
