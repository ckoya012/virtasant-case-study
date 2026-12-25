"use client";

import { ArrowDown, Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { slice } from "@/lib/cube";
import { monthLabel, num, perM, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension, type SpendRow } from "@/lib/types";
import { Card, Empty, Select } from "../blocks";
import type { ViewProps } from "../dashboard";
import { dimLabel, GROUPS } from "./common";

const MEASURES = {
  usd: "Billed spend",
  list: "List spend",
  discount: "Discount",
  tokens: "Tokens (billed)",
  perM: "$ / 1M billed tokens",
  share: "Share of spend",
} as const;
type Measure = keyof typeof MEASURES;
const COLUMNS = {
  none: "—",
  month: "Month",
  channel: "Channel",
  channelType: "Channel type",
  env: "Env",
  tokenType: "Token type",
  attribution: "Attribution",
} as const;
type Column = keyof typeof COLUMNS;
type Acc = { usd: number; list: number; tokens: number };

export function ExploreView({ data, filters, win }: ViewProps) {
  const [rowsBy, setRowsBy] = useState<Dimension[]>(["department", "team", "app"]);
  const [colBy, setColBy] = useState<Column>("month");
  const [measure, setMeasure] = useState<Measure>("usd");
  const [sortCol, setSortCol] = useState("__total");
  const spend = slice(data.spend, win, filters.dims);
  const grand = spend.reduce((s, r) => s + r.usd, 0);
  const colKey = (r: SpendRow) =>
    colBy === "none" ? "__total" : colBy === "month" ? r.month : dimLabel(colBy as Dimension, r);
  const cols = colBy === "none" ? [] : [...new Set(spend.map(colKey))].sort();
  const table = new Map<string, Map<string, Acc>>();
  for (const r of spend) {
    const rk = rowsBy.map((d) => dimLabel(d, r)).join(" › ");
    const row = table.get(rk) ?? new Map<string, Acc>();
    for (const k of new Set([colKey(r), "__total"])) {
      const a = row.get(k) ?? { usd: 0, list: 0, tokens: 0 };
      a.usd += r.usd;
      a.list += r.listUsd;
      a.tokens += r.tokens;
      row.set(k, a);
    }
    table.set(rk, row);
  }
  const value = (a?: Acc): number | null => {
    if (!a) return null;
    switch (measure) {
      case "usd":
        return a.usd;
      case "list":
        return a.list;
      case "discount":
        return a.list - a.usd;
      case "tokens":
        return a.tokens;
      case "perM":
        return a.tokens ? (a.usd / a.tokens) * 1e6 : null;
      case "share":
        return grand ? a.usd / grand : null;
    }
  };
  const fmt = (v: number | null) =>
    v === null
      ? "—"
      : measure === "tokens"
        ? num(v)
        : measure === "perM"
          ? perM(v)
          : measure === "share"
            ? `${(v * 100).toFixed(1)}%`
            : usd(v);
  const sorted = [...table.entries()].sort(
    (a, b) => (value(b[1].get(sortCol)) ?? -Infinity) - (value(a[1].get(sortCol)) ?? -Infinity),
  );
  const all = [...cols, "__total"];
  const max = Math.max(1e-12, ...sorted.map(([, r]) => value(r.get("__total")) ?? 0));
  const exportCsv = () => {
    const header = [...rowsBy.map((d) => DIMENSIONS[d]), ...all.map((c) => (c === "__total" ? "Total" : c))];
    const lines = sorted.map(([k, r]) => [
      ...k.split(" › "),
      ...all.map((c) => {
        const v = value(r.get(c));
        return v === null ? "" : String(Number(v.toFixed(6)));
      }),
    ]);
    const csv = [header, ...lines]
      .map((l) => l.map((v) => `"${v.replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `helias-ai-spend_${win[0]}_${win[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const dimOptions = Object.fromEntries(GROUPS.map((g) => [g, DIMENSIONS[g]])) as Record<Dimension, string>;
  return (
    <Card
      id="ex-pivot"
      title="Explore"
      subtitle={`${sorted.length} rows from ${spend.length} gold rows · total ${usd(grand)}`}
      actions={
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download aria-hidden /> Export CSV
        </Button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {[0, 1, 2].map((i) => (
          // Radix Select can't hold an empty value, so "no further level" is the "none" option.
          <Select<Dimension | "none">
            key={i}
            label={i === 0 ? "Rows" : "then"}
            value={rowsBy[i] ?? "none"}
            options={{ ...(i > 0 ? { none: "—" } : {}), ...dimOptions } as Record<Dimension | "none", string>}
            onChange={(v) => {
              const next = [...rowsBy];
              if (v === "none") next.splice(i);
              else next[i] = v;
              setRowsBy(next);
            }}
          />
        ))}
        <Select<Column>
          label="Columns"
          value={colBy}
          options={COLUMNS}
          onChange={(v) => {
            setColBy(v);
            setSortCol("__total");
          }}
        />
        <Select<Measure> label="Measure" value={measure} options={MEASURES} onChange={setMeasure} />
      </div>
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
        tabIndex={0}
        className="max-h-[640px] overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table className="w-full">
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              <th
                scope="col"
                className="border-b border-border py-2 text-left text-xs font-medium text-muted-foreground"
              >
                {rowsBy.map((d) => DIMENSIONS[d]).join(" › ")}
              </th>
              {all.map((c) => (
                <th
                  key={c}
                  scope="col"
                  aria-sort={sortCol === c ? "descending" : "none"}
                  className="border-b border-border py-2 pl-4 text-right text-xs font-medium text-muted-foreground"
                >
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setSortCol(c)}
                    className="-mr-2 h-6 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    {c === "__total" ? "Total" : colBy === "month" ? monthLabel(c) : c}
                    {sortCol === c && <ArrowDown className="size-3" aria-hidden />}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(([k, r]) => (
              <tr key={k} className="hover:bg-muted/50">
                <td className="relative border-b border-border py-1.5 pr-4 text-sm text-foreground">
                  <span
                    aria-hidden
                    className="absolute inset-y-1 left-0 rounded bg-chart-1/15"
                    style={{ width: `${Math.max(0, ((value(r.get("__total")) ?? 0) / max) * 100)}%` }}
                  />
                  <span className="relative">{k}</span>
                </td>
                {all.map((c) => (
                  <td
                    key={c}
                    className={`border-b border-border py-1.5 pl-4 text-right text-sm tabular-nums ${c === "__total" ? "font-medium text-foreground" : "text-muted-foreground"}`}
                  >
                    {fmt(value(r.get(c)))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {sorted.length === 0 && <Empty>No rows in this slice</Empty>}
      </div>
    </Card>
  );
}
