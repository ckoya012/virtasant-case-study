"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { slice } from "@/lib/cube";
import { monthLabel, num, perM, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension, type SpendRow } from "@/lib/types";
import type { ViewProps } from "../dashboard";
import { Card, Empty, Select } from "../ui";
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
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <Download className="size-3.5" aria-hidden /> Export CSV
        </button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {[0, 1, 2].map((i) => (
          <Select<Dimension | "">
            key={i}
            label={i === 0 ? "Rows" : "then"}
            value={rowsBy[i] ?? ""}
            options={{ ...(i > 0 ? { "": "—" } : {}), ...dimOptions } as Record<Dimension | "", string>}
            onChange={(v) => {
              const next = [...rowsBy];
              if (v) next[i] = v;
              else next.splice(i);
              setRowsBy(next.filter(Boolean));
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
      <div className="max-h-[640px] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-white">
            <tr>
              <th
                scope="col"
                className="border-b border-slate-200 py-2 text-left text-xs font-medium text-slate-500"
              >
                {rowsBy.map((d) => DIMENSIONS[d]).join(" › ")}
              </th>
              {all.map((c) => (
                <th
                  key={c}
                  scope="col"
                  aria-sort={sortCol === c ? "descending" : "none"}
                  className="border-b border-slate-200 py-2 pl-4 text-right text-xs font-medium text-slate-500"
                >
                  <button
                    type="button"
                    onClick={() => setSortCol(c)}
                    className="hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  >
                    {c === "__total" ? "Total" : colBy === "month" ? monthLabel(c) : c}
                    {sortCol === c ? " ↓" : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(([k, r]) => (
              <tr key={k} className="hover:bg-slate-50">
                <td className="relative border-b border-slate-100 py-1.5 pr-4 text-sm text-slate-900">
                  <span
                    aria-hidden
                    className="absolute inset-y-1 left-0 rounded bg-sky-100"
                    style={{ width: `${Math.max(0, ((value(r.get("__total")) ?? 0) / max) * 100)}%` }}
                  />
                  <span className="relative">{k}</span>
                </td>
                {all.map((c) => (
                  <td
                    key={c}
                    className={`border-b border-slate-100 py-1.5 pl-4 text-right text-sm tabular-nums ${c === "__total" ? "font-medium text-slate-900" : "text-slate-600"}`}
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
