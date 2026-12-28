"use client"

import { Check, ChevronDown, ChevronLeft, ChevronRight, ListFilter, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { vendorLabel } from "@/lib/brands"
import { type FacetOption, facet } from "@/lib/cube"
import {
  COMPARES,
  type Compare,
  comparison,
  GRAINS,
  type Grain,
  NO_GRAIN,
  RANGES,
  type Range,
} from "@/lib/filters"
import { ATTRIBUTION_LABEL, channelLabel, usd } from "@/lib/format"
import { DIMENSIONS, type Dimension, type SpendRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Brand } from "./blocks"
import type { ViewProps } from "./dashboard"

/** Filters grouped the way people think about the question: who, through what, which model, how owned. */
const GROUPS: { name: string; dims: Dimension[] }[] = [
  { name: "Organisation", dims: ["department", "team", "costCenter", "app", "env"] },
  { name: "Provider", dims: ["channel", "channelType"] },
  { name: "Model", dims: ["vendor", "family", "model"] },
  { name: "Ownership", dims: ["attribution"] },
]
const FILTERABLE = GROUPS.flatMap((g) => g.dims)

/** What a value belongs to, by dimension: a team's department, a model's family. */
const CONTEXT: Partial<Record<Dimension, keyof SpendRow>> = {
  team: "department",
  costCenter: "team",
  model: "family",
  family: "vendor",
  channel: "channelType",
}

interface Names {
  app: Map<string, string>
  context: Map<string, Map<string, string>>
}
const known = new WeakMap<readonly SpendRow[], Names>()

/** App names and each value's context, read off the rows once, when a menu or chip first needs them. */
function namesIn(rows: readonly SpendRow[]): Names {
  const hit = known.get(rows)
  if (hit) return hit
  const app = new Map<string, string>()
  const apps = new Map<string, string>()
  const context = new Map([["app", apps]])
  const pairs = Object.entries(CONTEXT).map(([dim, of]) => {
    const m = new Map<string, string>()
    context.set(dim, m)
    return { dim: dim as keyof SpendRow, of, m }
  })
  // Newest first: after a rename or a reorg, the latest name and owner are the ones shown.
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i] as SpendRow
    if (!app.has(r.app)) {
      app.set(r.app, r.appName)
      if (/^app\d+$/.test(r.app)) apps.set(r.app, `${r.app} · ${r.team}`)
    }
    for (const { dim, of, m } of pairs) {
      const v = r[dim] as string
      if (!m.has(v)) m.set(v, r[of] as string)
    }
  }
  const names = { app, context }
  known.set(rows, names)
  return names
}

/** Readable label and a line of context per option, learned from the rows themselves. */
function describe(rows: readonly SpendRow[]) {
  const label = (dim: Dimension, v: string): string => {
    if (!v) return "(none)"
    if (dim === "channel") return channelLabel(v)
    if (dim === "vendor") return vendorLabel(v)
    if (dim === "attribution") return ATTRIBUTION_LABEL[v] ?? v
    if (dim === "app") return namesIn(rows).app.get(v) || v
    return v
  }
  const hint = (dim: Dimension, v: string) => namesIn(rows).context.get(dim)?.get(v) || undefined
  return { label, hint }
}

/**
 * How the filter menus open, on every screen. Always below the trigger (a menu that flips above a
 * toolbar at the top of the page opens partly off-screen), capped to the height that is visible,
 * and on touch screens without focusing the search field: that would raise the keyboard and,
 * with it, shrink and shift the viewport the menu was placed in.
 */
const MENU = {
  side: "bottom",
  avoidCollisions: false,
  collisionPadding: 8,
  className:
    "w-[min(20rem,calc(100vw-1.5rem))] max-h-[var(--radix-popover-content-available-height)] overflow-hidden rounded-xl p-0",
  onOpenAutoFocus: (e: Event) => {
    if (window.matchMedia("(pointer: coarse)").matches) e.preventDefault()
  },
} as const

/** One cell of the toolbar's capsule: what it sets over its current value. */
const CELL =
  "flex min-w-0 flex-col justify-center rounded-xl px-3.5 py-1.5 text-left md:rounded-full xl:px-5"
const CELL_LABEL = "flex items-center gap-1 text-[13px] leading-5 font-semibold text-foreground"

/** A cell that opens a menu of radio items. */
function MenuCell<T extends string>({
  label,
  title,
  value,
  options,
  onChange,
  children,
}: {
  /** The menu's name; `title` is what the cell shows over its value. */
  label: string
  title: string
  value: T
  options: { value: T; name: string; detail?: string }[]
  onChange: (v: T) => void
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          CELL,
          "outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-secondary",
        )}
      >
        {title !== label && <span className="sr-only">{label}: </span>}
        <span className={CELL_LABEL}>
          {title}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </span>
        <span className="max-w-full truncate text-[13px] leading-5 text-muted-foreground">
          {children}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="min-w-64 rounded-xl p-1.5">
        <DropdownMenuLabel className="px-2.5 text-[12px] font-normal">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem
              key={o.value}
              value={o.value}
              className="items-start py-1.5 pl-2.5 text-[14px]"
            >
              <span className="flex flex-col">
                <span>{o.name}</span>
                {o.detail && (
                  <span className="max-w-64 text-[13px] text-muted-foreground">{o.detail}</span>
                )}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A span of days. Where the capsule is tight (tablets, small laptops) it leaves out the year, unless
 * that is not the year the page is showing.
 */
function Period({ span: text, thisYear }: { span: string; thisYear?: string }) {
  const [, dates = text, year = ""] = /^([^,]*)(, \d{4})$/.exec(text) ?? []
  const plain = year !== "" && (thisYear === undefined || year.endsWith(thisYear))
  return (
    <>
      {dates}
      <span className={plain ? "md:max-xl:hidden" : undefined}>{year}</span>
    </>
  )
}

/** The hairline between two cells once they sit in one row. */
const Divider = () => (
  <span aria-hidden className="hidden h-8 w-px shrink-0 self-center bg-border md:block" />
)

const BASIS = [
  {
    value: "asof" as const,
    name: "As of usage day",
    detail:
      "Spend stays with the team that owned the app when it was spent, as finance reported it.",
  },
  {
    value: "current" as const,
    name: "Current org",
    detail: "All history under today's teams, after reorgs.",
  },
]

/**
 * One toolbar, as a single capsule: when (range, comparison, grain), whose org (as of usage day or
 * current) and the Filter button, then a chip under it per active dimension. On phones the
 * capsule folds into a two-column card.
 */
export function FilterBar({ data, filters, set, setMany, win, cmp }: ViewProps) {
  const active = FILTERABLE.filter((d) => filters.dims[d]?.length)
  const { label, hint } = describe(data.spend)
  const setDim = (dim: Dimension, next: string[]) => set(dim, next.length ? next.join(",") : null)
  const clearAll = () => setMany(Object.fromEntries(active.map((d) => [d, null])))
  const optionsFor = (dim: Dimension) => () => facet(data.spend, win, filters.dims, dim)
  const showGrain = !NO_GRAIN.includes(filters.view)

  return (
    <section
      aria-label="Filters"
      className="material z-20 border-b border-border lg:sticky lg:top-0"
    >
      <div className="page-x py-3">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-raised md:flex md:w-fit md:max-w-full md:gap-0.5 md:rounded-full">
          <MenuCell<Range>
            label="Range"
            title={RANGES[filters.range]}
            value={filters.range}
            options={(Object.entries(RANGES) as [Range, string][]).map(([value, name]) => ({
              value,
              name,
            }))}
            onChange={(v) => set("range", v === "30d" ? null : v)}
          >
            <Period span={span(win)} />
          </MenuCell>
          <Divider />
          <MenuCell<Compare>
            label="Compare with"
            title="Compare with"
            value={filters.compare}
            options={(Object.entries(COMPARES) as [Compare, string][]).map(([value, name]) => ({
              value,
              name,
              detail: span(comparison(win, value)),
            }))}
            onChange={(v) => set("compare", v === "prev" ? null : v)}
          >
            <Period span={span(cmp)} thisYear={win[1].slice(0, 4)} />
          </MenuCell>
          <Divider />
          {/* Only where it regroups something: hidden on views that are monthly or have no timeline. */}
          {showGrain && (
            <>
              <div className={CELL}>
                <span className={CELL_LABEL} id="grain-label">
                  Show
                </span>
                <ToggleGroup
                  type="single"
                  value={filters.grain}
                  onValueChange={(v) => v && set("grain", v === "day" ? null : v)}
                  aria-labelledby="grain-label"
                  className="h-5 gap-3 rounded-none"
                >
                  {(Object.entries(GRAINS) as [Grain, string][]).map(([k, name]) => (
                    <ToggleGroupItem
                      key={k}
                      value={k}
                      // The ::after makes the tap target taller than the line of text.
                      className="relative h-5 min-w-0 rounded-sm px-0 text-[13px] font-normal text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-1.5 hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent aria-checked:font-semibold aria-checked:text-foreground aria-checked:underline aria-checked:decoration-brand aria-checked:decoration-2 aria-checked:underline-offset-4"
                    >
                      {name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <Divider />
            </>
          )}
          <MenuCell<"asof" | "current">
            label="Attribute spend to the org"
            title="Organisation"
            value={filters.attr}
            options={BASIS}
            onChange={(v) => set("attr", v === "asof" ? null : v)}
          >
            {BASIS.find((b) => b.value === filters.attr)?.name}
          </MenuCell>
          <AddFilter
            optionsFor={optionsFor}
            selected={(dim) => filters.dims[dim] ?? []}
            label={label}
            hint={hint}
            onChange={setDim}
          />
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-3">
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
            {active.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAll}
                className="h-8 rounded-full px-2.5 text-[13px] underline underline-offset-4 hover:bg-transparent"
              >
                Clear all
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  )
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
  align = "start",
}: {
  title: string
  trigger: ReactNode
  children: ReactNode
  onClose?: () => void
  /** The edge the popover shares with its trigger. */
  align?: "start" | "end"
}) {
  const [sheet, setSheet] = useState(false)
  const [pop, setPop] = useState(false)
  const change = (set: (o: boolean) => void) => (o: boolean) => {
    set(o)
    if (!o) onClose?.()
  }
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
              <SheetTitle className="text-[16px] font-semibold">{title}</SheetTitle>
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
          <PopoverContent {...MENU} align={align} sideOffset={10}>
            {children}
          </PopoverContent>
        </Popover>
      </span>
    </>
  )
}

/** "+ Filter": pick a dimension (grouped, searchable), then its values, in one popover. */
function AddFilter({
  optionsFor,
  selected,
  label,
  hint,
  onChange,
}: {
  optionsFor: (dim: Dimension) => () => FacetOption[]
  selected: (dim: Dimension) => string[]
  label: (dim: Dimension, v: string) => string
  hint: (dim: Dimension, v: string) => string | undefined
  onChange: (dim: Dimension, next: string[]) => void
}) {
  const [dim, setDim] = useState<Dimension | null>(null)
  return (
    <FilterSurface
      title={dim ? DIMENSIONS[dim] : "Filter by"}
      align="end"
      onClose={() => setDim(null)}
      trigger={
        <Button className="col-span-2 h-11 gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brand-foreground hover:bg-brand/90 aria-expanded:bg-brand/90 md:ml-1.5 md:self-center md:rounded-full xl:px-5">
          <ListFilter aria-hidden />
          Filter
        </Button>
      }
    >
      {dim ? (
        <>
          <button
            type="button"
            onClick={() => setDim(null)}
            className="flex w-full items-center gap-1 px-3 pt-3 text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" aria-hidden /> All filters
          </button>
          <FilterOptions
            dim={dim}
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
          <CommandInput placeholder="Filter by…" className="text-[14px]" />
          <CommandList className="max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-3rem))]">
            <CommandEmpty className="py-4 text-xs">No such filter</CommandEmpty>
            {GROUPS.map((g) => (
              <CommandGroup key={g.name} heading={g.name}>
                {g.dims.map((d) => {
                  const n = selected(d).length
                  return (
                    <CommandItem
                      key={d}
                      value={DIMENSIONS[d]}
                      onSelect={() => setDim(d)}
                      className="py-2 text-[14px] [&>svg:last-child]:hidden" // shadcn's own check mark
                    >
                      <span className="flex-1">{DIMENSIONS[d]}</span>
                      {n > 0 && (
                        <span className="text-xs font-medium tabular-nums">{n} selected</span>
                      )}
                      <ChevronRight className="text-muted-foreground" aria-hidden />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      )}
    </FilterSurface>
  )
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
  dim: Dimension
  options: () => FacetOption[]
  selected: string[]
  label: (v: string) => string
  hint: (v: string) => string | undefined
  onChange: (next: string[]) => void
}) {
  const name = DIMENSIONS[dim]
  const text =
    selected.length > 2
      ? `${selected.length} selected`
      : selected.map((v, i) => (
          <span key={v}>
            {i > 0 && ", "}
            <Branded dim={dim} value={v}>
              {label(v)}
            </Branded>
          </span>
        ))
  return (
    <span className="flex h-8 items-center rounded-full border border-foreground bg-card text-[13px]">
      <FilterSurface
        title={name}
        trigger={
          <button
            type="button"
            className="flex h-full max-w-64 items-center gap-1 rounded-l-full pl-3 pr-1 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${name}: ${selected.map(label).join(", ")}. Change`}
          >
            <span className="text-muted-foreground">{name}</span>
            <span className="truncate font-semibold">{text}</span>
          </button>
        }
      >
        <FilterOptions
          dim={dim}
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
        className="grid h-full w-8 place-items-center rounded-r-full outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Remove the ${name} filter`}
      >
        <X className="size-4" aria-hidden />
      </button>
    </span>
  )
}

/** A filter value's label, with its logo when the dimension is a channel or model vendor. */
function Branded({ dim, value, children }: { dim: Dimension; value: string; children: string }) {
  return dim === "channel" || dim === "vendor" ? <Brand name={value}>{children}</Brand> : children
}

const DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const YEAR = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})
/** "Sep 27 – Dec 25, 2026": readable, and fixed (UTC) so server and client render the same text. */
function span([a, b]: [string, string]): string {
  const from = new Date(`${a}T00:00:00Z`)
  const to = new Date(`${b}T00:00:00Z`)
  return `${(a.slice(0, 4) === b.slice(0, 4) ? DATE : YEAR).format(from)} – ${YEAR.format(to)}`
}

function FilterOptions({
  dim,
  name,
  options: compute,
  selected,
  label,
  hint,
  onChange,
}: {
  dim: Dimension
  name: string
  options: () => FacetOption[]
  selected: string[]
  label: (v: string) => string
  hint: (v: string) => string | undefined
  onChange: (next: string[]) => void
}) {
  const options = compute()
  const toggle = (v: string) =>
    onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v])
  const total = options.reduce((s, o) => s + o.usd, 0)
  const available = options.filter((o) => !o.empty).length
  return (
    <>
      {/* Plain substring search: fuzzy matching surprises ("care" would match "search · storefront"). */}
      <Command
        filter={(value, search) =>
          value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
        }
      >
        <div className="flex items-baseline justify-between px-3 pt-3 text-[13px]">
          <span className="font-semibold">{name}</span>
          <span className="text-muted-foreground tabular-nums">
            {selected.length
              ? `${selected.length} of ${options.length} selected`
              : `${available} with spend`}
          </span>
        </div>
        <CommandInput placeholder={`Search ${name.toLowerCase()}…`} className="text-[14px]" />
        <CommandList className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-7rem))]">
          <CommandEmpty className="py-4 text-xs">No {name.toLowerCase()} matches</CommandEmpty>
          <CommandGroup>
            {options.map((o) => {
              const on = selected.includes(o.value)
              const h = hint(o.value)
              const share = total ? o.usd / total : 0
              return (
                <CommandItem
                  key={o.value}
                  value={`${label(o.value)} ${o.value} ${h ?? ""}`}
                  onSelect={() => toggle(o.value)}
                  className="items-start gap-2.5 py-2 text-[13px] [&>svg:last-child]:hidden"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-sm border",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card",
                    )}
                  >
                    {on && <Check className="size-4 text-primary-foreground" strokeWidth={2.5} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      <Branded dim={dim} value={o.value}>
                        {label(o.value)}
                      </Branded>
                    </span>
                    {h && (
                      <span className="block truncate text-[12px] text-muted-foreground">{h}</span>
                    )}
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
              )
            })}
          </CommandGroup>
        </CommandList>
        <div className="flex gap-1 border-t p-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-9 flex-1 text-[13px]"
            disabled={available === 0}
            onClick={() => onChange(options.filter((o) => !o.empty).map((o) => o.value))}
          >
            Select all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 flex-1 text-[13px]"
            disabled={!selected.length}
            onClick={() => onChange([])}
          >
            Clear
          </Button>
        </div>
      </Command>
    </>
  )
}
