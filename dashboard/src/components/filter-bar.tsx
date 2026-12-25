"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useState } from "react";
import { values } from "@/lib/cube";
import { COMPARES, type Compare, GRAINS, type Grain, RANGES, type Range } from "@/lib/filters";
import { channelLabel } from "@/lib/format";
import { DIMENSIONS, type Dimension } from "@/lib/types";
import type { ViewProps } from "./dashboard";
import { Segmented, Select } from "./ui";

const FILTERABLE: Dimension[] = [
  "department",
  "team",
  "costCenter",
  "app",
  "env",
  "channel",
  "channelType",
  "vendor",
  "family",
  "model",
  "attribution",
];
const display = (dim: Dimension, v: string) => (dim === "channel" ? channelLabel(v) : v || "(blank)");

export function FilterBar({
  data,
  filters,
  set,
  setMany,
  win,
  cmp,
  pending,
}: ViewProps & { pending: boolean }) {
  const active = FILTERABLE.filter((d) => filters.dims[d]?.length);
  return (
    <div className="z-20 space-y-2 lg:sticky lg:top-0 border-b border-slate-200 bg-slate-50/95 px-6 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3">
        <Select<Range>
          label="Range"
          value={filters.range}
          options={RANGES}
          onChange={(v) => set("range", v === "30d" ? null : v)}
        />
        <Segmented<Grain>
          label="Time grain"
          value={filters.grain}
          options={GRAINS}
          onChange={(v) => set("grain", v === "day" ? null : v)}
        />
        <Select<Compare>
          label="Compare with"
          value={filters.compare}
          options={COMPARES}
          onChange={(v) => set("compare", v === "prev" ? null : v)}
        />
        <Segmented<"asof" | "current">
          label="Attribution"
          value={filters.attr}
          options={{ asof: "As of usage day", current: "Current org" }}
          onChange={(v) => set("attr", v === "asof" ? null : v)}
        />
        <span className="text-xs tabular-nums text-slate-500">
          {win[0]} → {win[1]}{" "}
          <span className="text-slate-400">
            vs {cmp[0]} → {cmp[1]}
          </span>
        </span>
        {pending && (
          <span role="status" className="text-xs text-slate-500">
            Updating…
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERABLE.map((dim) => (
          <DimensionFilter
            key={dim}
            dim={dim}
            options={values(data.spend, dim, (r) => r.usd)}
            selected={filters.dims[dim] ?? []}
            onChange={(next) => set(dim, next.length ? next.join(",") : null)}
          />
        ))}
        {active.length > 0 && (
          <button
            type="button"
            onClick={() => setMany(Object.fromEntries(active.map((d) => [d, null])))}
            className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <X className="size-3" aria-hidden /> Clear all filters
          </button>
        )}
      </div>
      {active.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap gap-1.5">
          {active.flatMap((dim) =>
            (filters.dims[dim] ?? []).map((v) => (
              <li key={`${dim}:${v}`}>
                <button
                  type="button"
                  onClick={() => set(dim, (filters.dims[dim] ?? []).filter((x) => x !== v).join(",") || null)}
                  className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-900 hover:bg-sky-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  aria-label={`Remove filter ${DIMENSIONS[dim]}: ${display(dim, v)}`}
                >
                  {DIMENSIONS[dim]}: {display(dim, v)} <X className="size-3" aria-hidden />
                </button>
              </li>
            )),
          )}
        </ul>
      )}
    </div>
  );
}

function DimensionFilter({
  dim,
  options,
  selected,
  onChange,
}: {
  dim: Dimension;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const id = `filter-${dim}`;
  const shown = options.filter((o) => display(dim, o).toLowerCase().includes(search.toLowerCase()));
  const toggle = (v: string) =>
    onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);
  return (
    <div>
      <button
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        style={{ anchorName: `--${id}` } as React.CSSProperties}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${selected.length ? "border-sky-300 bg-sky-50 text-sky-900" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"}`}
      >
        {DIMENSIONS[dim]}
        {selected.length ? ` (${selected.length})` : ""} <ChevronDown className="size-3" aria-hidden />
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`Filter by ${DIMENSIONS[dim]}`}
        style={
          {
            positionAnchor: `--${id}`,
            top: "anchor(bottom)",
            left: "anchor(left)",
            marginTop: 4,
          } as React.CSSProperties
        }
        className="w-64 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-lg"
      >
        <label className="mb-1 flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5">
          <Search className="size-3.5 text-slate-400" aria-hidden />
          <span className="sr-only">Search {DIMENSIONS[dim]}</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            className="w-full bg-transparent text-xs outline-none"
          />
        </label>
        <ul className="max-h-64 overflow-y-auto">
          {shown.map((o) => (
            <li key={o}>
              <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-slate-50">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={selected.includes(o)}
                  onChange={() => toggle(o)}
                />
                <span
                  aria-hidden
                  className={`grid size-3.5 shrink-0 place-items-center rounded border peer-focus-visible:ring-2 peer-focus-visible:ring-sky-500 ${selected.includes(o) ? "border-sky-600 bg-sky-600" : "border-slate-400"}`}
                >
                  {selected.includes(o) && <Check className="size-2.5 text-white" strokeWidth={3} />}
                </span>
                <span className="truncate">{display(dim, o)}</span>
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="px-2 py-3 text-xs text-slate-500">No matches</li>}
        </ul>
      </div>
    </div>
  );
}
