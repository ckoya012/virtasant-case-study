"use client";

import {
  Building2,
  Check,
  ChevronDown,
  Cpu,
  Info,
  type LucideIcon,
  Plug,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type FacetOption, facet } from "@/lib/cube";
import { COMPARES, type Compare, GRAINS, type Grain, RANGES, type Range } from "@/lib/filters";
import { ATTRIBUTION_LABEL, channelLabel, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension, type SpendRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Segmented, Select } from "./blocks";
import type { ViewProps } from "./dashboard";

/** Filters grouped the way people think about the question: who, through what, which model, how owned. */
const GROUPS: { name: string; icon: LucideIcon; dims: Dimension[] }[] = [
  { name: "Organisation", icon: Building2, dims: ["department", "team", "costCenter", "app", "env"] },
  { name: "Provider", icon: Plug, dims: ["channel", "channelType"] },
  { name: "Model", icon: Cpu, dims: ["vendor", "family", "model"] },
  { name: "Ownership", icon: Tag, dims: ["attribution"] },
];
const FILTERABLE = GROUPS.flatMap((g) => g.dims);

/** Readable label and a line of context per option, learned from the rows themselves. */
function describe(rows: readonly SpendRow[]) {
  const appName = new Map<string, string>();
  const ctx = new Map<string, string>(); // `${dim}:${value}` -> context
  for (const r of rows) {
    if (r.app && !appName.has(r.app)) appName.set(r.app, r.appName);
    if (/^app\d+$/.test(r.app)) ctx.set(`app:${r.app}`, `${r.app} · ${r.team}`);
    ctx.set(`team:${r.team}`, r.department);
    ctx.set(`costCenter:${r.costCenter}`, r.team);
    ctx.set(`model:${r.model}`, r.family);
    ctx.set(`family:${r.family}`, r.vendor);
    ctx.set(`channel:${r.channel}`, r.channelType);
  }
  const label = (dim: Dimension, v: string): string => {
    if (!v) return "(none)";
    if (dim === "channel") return channelLabel(v);
    if (dim === "attribution") return ATTRIBUTION_LABEL[v] ?? v;
    if (dim === "app") return appName.get(v) || v;
    return v;
  };
  const hint = (dim: Dimension, v: string) => ctx.get(`${dim}:${v}`) || undefined;
  return { label, hint };
}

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
  const { label, hint } = describe(data.spend);
  const setDim = (dim: Dimension, next: string[]) => set(dim, next.length ? next.join(",") : null);
  const clearAll = () => setMany(Object.fromEntries(active.map((d) => [d, null])));
  const selectors = GROUPS.map((g) => (
    <fieldset key={g.name} className="flex flex-wrap items-center gap-1.5">
      <legend className="sr-only">{g.name}</legend>
      <span aria-hidden className="flex items-center gap-1 pr-0.5 text-[12px] text-muted-foreground">
        <g.icon className="size-3.5" /> {g.name}
      </span>
      {g.dims.map((dim) => (
        <DimensionFilter
          key={dim}
          dim={dim}
          options={() => facet(data.spend, win, filters.dims, dim)}
          selected={filters.dims[dim] ?? []}
          label={(v) => label(dim, v)}
          hint={(v) => hint(dim, v)}
          onChange={(next) => setDim(dim, next)}
        />
      ))}
    </fieldset>
  ));
  const timeControls = (
    <>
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
      <div className="flex items-center gap-1">
        <Segmented<"asof" | "current">
          label="Attribution basis"
          value={filters.attr}
          options={{ asof: "As of usage day", current: "Current org" }}
          onChange={(v) => set("attr", v === "asof" ? null : v)}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="What is the attribution basis?">
              <Info aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">
            As of usage day: spend stays with the team that owned the app when it was spent, as finance
            reported it. Current org: all history under today's teams.
          </TooltipContent>
        </Tooltip>
      </div>
    </>
  );

  return (
    <section
      aria-label="Filters"
      className="material z-20 space-y-2.5 border-b border-black/[0.06] px-6 py-3 lg:sticky lg:top-0"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Select<Range>
          label="Range"
          value={filters.range}
          options={RANGES}
          onChange={(v) => set("range", v === "30d" ? null : v)}
        />
        <span className="text-[13px] text-muted-foreground tabular-nums">
          <span className="font-medium text-foreground">{span(win)}</span> vs {span(cmp)}
        </span>
        <div className="hidden flex-wrap items-center gap-x-4 gap-y-2 md:flex">{timeControls}</div>
        {pending && (
          <span role="status" className="text-xs text-muted-foreground">
            Updating…
          </span>
        )}
        {/* Small screens: everything but the range lives in a sheet. */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="ml-auto h-8 rounded-lg bg-card md:hidden">
              <SlidersHorizontal aria-hidden /> Filters
              {active.length > 0 && (
                <Badge className="h-4 min-w-4 rounded-full px-1 text-[10px]">{active.length}</Badge>
              )}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>Options narrow to what exists under the other filters.</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <div className="flex flex-wrap items-center gap-3">{timeControls}</div>
              {selectors}
              {active.length > 0 && (
                <Button variant="outline" size="sm" onClick={clearAll}>
                  <X aria-hidden /> Clear all filters
                </Button>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <div className="hidden flex-wrap items-center gap-x-5 gap-y-2 md:flex">{selectors}</div>

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] text-muted-foreground">Showing only</span>
          <ul aria-label="Active filters" className="flex flex-wrap gap-1.5">
            {active.map((dim) => {
              const vs = filters.dims[dim] ?? [];
              const text = vs.length > 3 ? `${vs.length} selected` : vs.map((v) => label(dim, v)).join(", ");
              return (
                <li key={dim}>
                  <Badge
                    variant="secondary"
                    className="h-6 gap-1 rounded-full border-0 bg-primary/[0.08] pl-2.5 pr-0.5 text-[12px] font-normal text-primary"
                  >
                    <span className="text-primary/75">{DIMENSIONS[dim]}:</span>
                    <span className="max-w-56 truncate">{text}</span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="size-5 rounded-full text-primary hover:bg-primary/10 hover:text-primary"
                      onClick={() => set(dim, null)}
                      aria-label={`Remove the ${DIMENSIONS[dim]} filter`}
                    >
                      <X aria-hidden />
                    </Button>
                  </Badge>
                </li>
              );
            })}
          </ul>
          <Button
            variant="ghost"
            size="sm"
            onClick={clearAll}
            className="h-6 rounded-full px-2.5 text-[12px] text-primary hover:bg-primary/10 hover:text-primary"
          >
            Clear all
          </Button>
        </div>
      )}
    </section>
  );
}

const DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const YEAR = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
/** "Sep 27 – Dec 25, 2026": readable, and fixed (UTC) so server and client render the same text. */
function span([a, b]: [string, string]): string {
  const from = new Date(`${a}T00:00:00Z`);
  const to = new Date(`${b}T00:00:00Z`);
  return `${(a.slice(0, 4) === b.slice(0, 4) ? DATE : YEAR).format(from)} – ${YEAR.format(to)}`;
}

/** One dimension's multi-select: a Radix popover with a searchable list, spend per option. */
function DimensionFilter({
  dim,
  options,
  selected,
  label,
  hint,
  onChange,
}: {
  dim: Dimension;
  /** Computed only while the list is open: faceting every dimension on every render is the
   * single biggest cost on a long history. */
  options: () => FacetOption[];
  selected: string[];
  label: (v: string) => string;
  hint: (v: string) => string | undefined;
  onChange: (next: string[]) => void;
}) {
  const name = DIMENSIONS[dim];
  const trigger =
    selected.length === 0 ? null : selected.length === 1 ? label(selected[0] ?? "") : `${selected.length}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "h-8 max-w-60 rounded-lg border-input bg-card px-2.5 text-[13px] font-normal shadow-[0_0.5px_1px_rgb(0_0_0/0.06)]",
            selected.length &&
              "border-primary/30 bg-primary/[0.08] text-primary hover:bg-primary/[0.12] hover:text-primary",
          )}
          aria-label={trigger ? `${name}: ${selected.map(label).join(", ")}` : `Filter by ${name}`}
        >
          <span className={cn(selected.length && "text-primary/80")}>{name}</span>
          {trigger && <span className="truncate">{trigger}</span>}
          <ChevronDown
            className={cn(selected.length ? "text-primary/70" : "text-muted-foreground")}
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 overflow-hidden rounded-xl p-0 shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_12px_32px_rgb(0_0_0/0.14)]"
      >
        <FilterOptions
          name={name}
          options={options}
          selected={selected}
          label={label}
          hint={hint}
          onChange={onChange}
        />
      </PopoverContent>
    </Popover>
  );
}

function FilterOptions({
  name,
  options: compute,
  selected,
  label,
  hint,
  onChange,
}: {
  name: string;
  options: () => FacetOption[];
  selected: string[];
  label: (v: string) => string;
  hint: (v: string) => string | undefined;
  onChange: (next: string[]) => void;
}) {
  const options = compute();
  const toggle = (v: string) =>
    onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);
  const total = options.reduce((s, o) => s + o.usd, 0);
  const available = options.filter((o) => !o.empty).length;
  return (
    <>
      {/* Plain substring search: fuzzy matching surprises ("care" would match "search · storefront"). */}
      <Command
        filter={(value, search) => (value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}
      >
        <div className="flex items-baseline justify-between px-3 pt-2.5 text-xs">
          <span className="font-medium">{name}</span>
          <span className="text-muted-foreground tabular-nums">
            {selected.length ? `${selected.length} of ${options.length} selected` : `${available} with spend`}
          </span>
        </div>
        <CommandInput placeholder={`Search ${name.toLowerCase()}…`} className="text-xs" />
        <CommandList className="max-h-72">
          <CommandEmpty className="py-4 text-xs">No {name.toLowerCase()} matches</CommandEmpty>
          <CommandGroup>
            {options.map((o) => {
              const on = selected.includes(o.value);
              const h = hint(o.value);
              const share = total ? o.usd / total : 0;
              return (
                <CommandItem
                  key={o.value}
                  value={`${label(o.value)} ${o.value} ${h ?? ""}`}
                  onSelect={() => toggle(o.value)}
                  className="items-start gap-2 text-xs"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-[3px] border",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card",
                    )}
                  >
                    {on && <Check className="size-2.5" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{label(o.value)}</span>
                    {h && <span className="block truncate text-[11px] text-muted-foreground">{h}</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
                    <span className="text-muted-foreground tabular-nums">
                      {o.empty ? "no spend" : usd(o.usd)}
                    </span>
                    <span aria-hidden className="h-0.5 w-12 rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-chart-1"
                        style={{ width: `${share * 100}%` }}
                      />
                    </span>
                  </span>
                  <span className="sr-only">{on ? ", selected" : ""}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
        <div className="flex gap-1 border-t p-1">
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 text-xs"
            disabled={available === 0}
            onClick={() => onChange(options.filter((o) => !o.empty).map((o) => o.value))}
          >
            Select all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 text-xs"
            disabled={!selected.length}
            onClick={() => onChange([])}
          >
            Clear
          </Button>
        </div>
      </Command>
    </>
  );
}
