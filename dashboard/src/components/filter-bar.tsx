"use client";

import {
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  ListFilter,
  type LucideIcon,
  Plug,
  Tag,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { type FacetOption, facet } from "@/lib/cube";
import { COMPARES, type Compare, comparison, GRAINS, type Grain, RANGES, type Range } from "@/lib/filters";
import { ATTRIBUTION_LABEL, channelLabel, usd } from "@/lib/format";
import { DIMENSIONS, type Dimension, type SpendRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Segmented } from "./blocks";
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

/**
 * How the filter menus open, on every screen. Always below the trigger (a menu that flips above a
 * toolbar at the top of the page opens partly off-screen), capped to the height that is visible,
 * and on touch screens without focusing the search field: that would raise the keyboard and,
 * with it, shrink and shift the viewport the menu was placed in.
 */
const MENU = {
  align: "start",
  side: "bottom",
  avoidCollisions: false,
  collisionPadding: 8,
  className:
    "w-[min(20rem,calc(100vw-1.5rem))] max-h-[var(--radix-popover-content-available-height)] overflow-hidden rounded-xl p-0 shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_12px_32px_rgb(0_0_0/0.14)]",
  onOpenAutoFocus: (e: Event) => {
    if (window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
  },
} as const;

/** A quiet toolbar menu: a label-free button that names its current choice, opening radio items. */
function MenuButton<T extends string>({
  label,
  value,
  options,
  onChange,
  icon: Icon,
  children,
  quiet = false,
}: {
  label: string;
  value: T;
  options: { value: T; name: string; detail?: string }[];
  onChange: (v: T) => void;
  icon?: LucideIcon;
  children: ReactNode;
  quiet?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={quiet ? "ghost" : "outline"}
          size="sm"
          className={cn(
            "h-8 gap-1.5 rounded-lg px-2.5 text-[13px] font-normal",
            quiet
              ? "text-muted-foreground hover:text-foreground"
              : "bg-card shadow-[0_0.5px_1px_rgb(0_0_0/0.06)]",
          )}
        >
          {Icon && <Icon className="text-muted-foreground" aria-hidden />}
          <span className="sr-only">{label}: </span>
          {children}
          <ChevronDown className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56 rounded-xl">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} className="items-start text-[13px]">
              <span className="flex flex-col">
                <span>{o.name}</span>
                {o.detail && <span className="max-w-64 text-xs text-muted-foreground">{o.detail}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const BASIS = [
  {
    value: "asof" as const,
    name: "As of usage day",
    detail: "Spend stays with the team that owned the app when it was spent, as finance reported it.",
  },
  {
    value: "current" as const,
    name: "Current org",
    detail: "All history under today's teams, after reorgs.",
  },
];

/**
 * One toolbar: when (range, comparison, grain), what (a Filter button, then one chip per active
 * dimension) and whose org (as of usage day or current). Dimensions stay out of sight until used.
 */
export function FilterBar({ data, filters, set, setMany, win, cmp }: ViewProps) {
  const active = FILTERABLE.filter((d) => filters.dims[d]?.length);
  const { label, hint } = describe(data.spend);
  const setDim = (dim: Dimension, next: string[]) => set(dim, next.length ? next.join(",") : null);
  const clearAll = () => setMany(Object.fromEntries(active.map((d) => [d, null])));
  const optionsFor = (dim: Dimension) => () => facet(data.spend, win, filters.dims, dim);

  return (
    <section
      aria-label="Filters"
      className="material z-20 flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-black/[0.06] px-6 py-2.5 lg:sticky lg:top-0"
    >
      <MenuButton<Range>
        label="Range"
        icon={CalendarDays}
        value={filters.range}
        options={(Object.entries(RANGES) as [Range, string][]).map(([value, name]) => ({ value, name }))}
        onChange={(v) => set("range", v === "30d" ? null : v)}
      >
        <span>{RANGES[filters.range]}</span>
        <span className="text-muted-foreground tabular-nums">{span(win)}</span>
      </MenuButton>
      <MenuButton<Compare>
        quiet
        label="Compare with"
        value={filters.compare}
        options={(Object.entries(COMPARES) as [Compare, string][]).map(([value, name]) => ({
          value,
          name,
          detail: span(comparison(win, value)),
        }))}
        onChange={(v) => set("compare", v === "prev" ? null : v)}
      >
        <span className="tabular-nums">vs {span(cmp)}</span>
      </MenuButton>
      <Segmented<Grain>
        label="Time grain"
        value={filters.grain}
        options={GRAINS}
        onChange={(v) => set("grain", v === "day" ? null : v)}
      />

      <MenuButton<"asof" | "current">
        quiet
        label="Attribute spend to the org"
        icon={Building2}
        value={filters.attr}
        options={BASIS}
        onChange={(v) => set("attr", v === "asof" ? null : v)}
      >
        {filters.attr === "asof" ? "Org as of usage day" : "Current org"}
      </MenuButton>

      <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />

      <AddFilter
        optionsFor={optionsFor}
        selected={(dim) => filters.dims[dim] ?? []}
        label={label}
        hint={hint}
        onChange={setDim}
      />
      {active.length > 0 && (
        <ul aria-label="Active filters" className="contents">
          {active.map((dim) => (
            <li key={dim}>
              <FilterChip
                dim={dim}
                options={optionsFor(dim)}
                selected={filters.dims[dim] ?? []}
                label={(v) => label(dim, v)}
                hint={(v) => hint(dim, v)}
                onChange={(next) => setDim(dim, next)}
              />
            </li>
          ))}
        </ul>
      )}
      {active.length > 1 && (
        <Button
          variant="ghost"
          size="sm"
          onClick={clearAll}
          className="h-7 rounded-full px-2.5 text-[12px] text-muted-foreground hover:text-foreground"
        >
          Clear all
        </Button>
      )}
    </section>
  );
}

/**
 * Where a filter menu opens: a bottom sheet on phones, a popover from the small breakpoint up.
 * A popover is anchored to its trigger, so on a phone (toolbar near the top, keyboard taking the
 * bottom half) it gets a sliver of screen; a sheet always has room. CSS shows one trigger or the
 * other (no device sniffing); each surface keeps its own open state, so only the tapped one opens.
 */
function FilterSurface({
  title,
  trigger,
  children,
  onClose,
}: {
  title: string;
  trigger: ReactNode;
  children: ReactNode;
  onClose?: () => void;
}) {
  const [sheet, setSheet] = useState(false);
  const [pop, setPop] = useState(false);
  const change = (set: (o: boolean) => void) => (o: boolean) => {
    set(o);
    if (!o) onClose?.();
  };
  return (
    <>
      <span className="contents sm:hidden">
        <Sheet open={sheet} onOpenChange={change(setSheet)}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            side="bottom"
            onOpenAutoFocus={(e) => e.preventDefault()}
            className="max-h-[85dvh] gap-0 rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)]"
          >
            <SheetHeader className="px-4 pb-1 pt-4">
              <SheetTitle className="text-[15px]">{title}</SheetTitle>
            </SheetHeader>
            {/* The lists size themselves to this, as they do to a popover's available height. */}
            <div
              className="min-h-0 flex-1"
              style={{ "--radix-popover-content-available-height": "72dvh" } as React.CSSProperties}
            >
              {children}
            </div>
          </SheetContent>
        </Sheet>
      </span>
      <span className="hidden sm:contents">
        <Popover open={pop} onOpenChange={change(setPop)}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent {...MENU}>{children}</PopoverContent>
        </Popover>
      </span>
    </>
  );
}

/** "+ Filter": pick a dimension (grouped, searchable), then its values, in one popover. */
function AddFilter({
  optionsFor,
  selected,
  label,
  hint,
  onChange,
}: {
  optionsFor: (dim: Dimension) => () => FacetOption[];
  selected: (dim: Dimension) => string[];
  label: (dim: Dimension, v: string) => string;
  hint: (dim: Dimension, v: string) => string | undefined;
  onChange: (dim: Dimension, next: string[]) => void;
}) {
  const [dim, setDim] = useState<Dimension | null>(null);
  return (
    <FilterSurface
      title={dim ? DIMENSIONS[dim] : "Filter by"}
      onClose={() => setDim(null)}
      trigger={
        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 rounded-lg bg-card px-2.5 text-[13px] font-normal shadow-[0_0.5px_1px_rgb(0_0_0/0.06)]"
        >
          <ListFilter className="text-muted-foreground" aria-hidden />
          Filter
        </Button>
      }
    >
      {dim ? (
        <>
          <button
            type="button"
            onClick={() => setDim(null)}
            className="flex w-full items-center gap-1 px-3 pt-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-3.5" aria-hidden /> All filters
          </button>
          <FilterOptions
            name={DIMENSIONS[dim]}
            options={optionsFor(dim)}
            selected={selected(dim)}
            label={(v) => label(dim, v)}
            hint={(v) => hint(dim, v)}
            onChange={(next) => onChange(dim, next)}
          />
        </>
      ) : (
        <Command>
          <CommandInput placeholder="Filter by…" className="text-xs" />
          <CommandList className="max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-3rem))]">
            <CommandEmpty className="py-4 text-xs">No such filter</CommandEmpty>
            {GROUPS.map((g) => (
              <CommandGroup key={g.name} heading={g.name}>
                {g.dims.map((d) => {
                  const n = selected(d).length;
                  return (
                    <CommandItem
                      key={d}
                      value={DIMENSIONS[d]}
                      onSelect={() => setDim(d)}
                      className="text-[13px]"
                    >
                      <g.icon className="text-muted-foreground" aria-hidden />
                      <span className="flex-1">{DIMENSIONS[d]}</span>
                      {n > 0 && <span className="text-xs text-primary tabular-nums">{n} selected</span>}
                      <ChevronRight className="text-muted-foreground" aria-hidden />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      )}
    </FilterSurface>
  );
}

/** An active filter: "Team · storefront, fpa", opening its values; × removes it. */
function FilterChip({
  dim,
  options,
  selected,
  label,
  hint,
  onChange,
}: {
  dim: Dimension;
  options: () => FacetOption[];
  selected: string[];
  label: (v: string) => string;
  hint: (v: string) => string | undefined;
  onChange: (next: string[]) => void;
}) {
  const name = DIMENSIONS[dim];
  const text = selected.length > 2 ? `${selected.length} selected` : selected.map(label).join(", ");
  return (
    <span className="flex h-7 items-center rounded-full bg-primary/[0.08] text-[12px] text-primary">
      <FilterSurface
        title={name}
        trigger={
          <button
            type="button"
            className="flex h-full max-w-64 items-center gap-1 rounded-l-full pl-2.5 pr-1 outline-none hover:bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${name}: ${selected.map(label).join(", ")}. Change`}
          >
            <span className="text-primary/70">{name}</span>
            <span className="truncate font-medium">{text}</span>
          </button>
        }
      >
        <FilterOptions
          name={name}
          options={options}
          selected={selected}
          label={label}
          hint={hint}
          onChange={onChange}
        />
      </FilterSurface>
      <button
        type="button"
        onClick={() => onChange([])}
        className="grid size-7 place-items-center rounded-r-full outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Remove the ${name} filter`}
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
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
        <CommandList className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-7rem))]">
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
