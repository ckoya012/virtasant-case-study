"use client"

import { AlertTriangle, ChevronRight, Menu } from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { type ComponentType, type MouseEvent, type ReactNode, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  addDays,
  comparison,
  type Filters,
  readFilters,
  VIEWS,
  type View,
  window,
} from "@/lib/filters"
import { ago, channelLabel, dayLabel, localClock, localDayZone, localTime } from "@/lib/format"
import type { Recent } from "@/lib/parts"
import type { Dataset, Dimension } from "@/lib/types"
import { underTodaysOrg, useRecent, useWhole } from "@/lib/use-dataset"
import { useNow } from "@/lib/use-now"
import { cn } from "@/lib/utils"
import { FilterBar } from "./filter-bar"
import { ViewSkeleton } from "./skeletons"
import { AttributionView } from "./views/attribution"
import { BreakdownView } from "./views/breakdown"
import { BudgetsView } from "./views/budgets"
import { ChannelsView } from "./views/channels"
import { DriversView } from "./views/drivers"
import { ExploreView } from "./views/explore"
import { OverviewView } from "./views/overview"
import { PatternsView } from "./views/patterns"
import { TrustView } from "./views/trust"
import { UsageView } from "./views/usage"
import { WasteView } from "./views/waste"

export interface ViewProps {
  data: Dataset
  filters: Filters
  /** The selected window and its comparison window, inclusive ISO dates. */
  win: [string, string]
  cmp: [string, string]
  latest: string
  set: (key: string, value: string | null) => void
  setMany: (changes: Record<string, string | null>) => void
  /** Filter to these values, or clear them when they are already the filter (click again to undo). */
  pick: (changes: Partial<Record<Dimension, string | null>>) => void
  providers: Providers
}

/**
 * The chat brings its own libraries (AI SDK, Markdown, syntax highlighting, SQL formatting), larger
 * than the rest of the app together, so it loads apart: when it is the page asked for, as soon as a
 * pointer or focus reaches its link, or else on click.
 */
const loadAsk = () => import("./views/ask")
const AskView = dynamic(() => loadAsk().then((m) => m.AskView), {
  loading: () => <ViewSkeleton view="ask" />,
})
if (typeof location !== "undefined" && new URLSearchParams(location.search).get("view") === "ask")
  void loadAsk()

const VIEW_COMPONENT: Record<View, ComponentType<ViewProps>> = {
  overview: OverviewView,
  breakdown: BreakdownView,
  usage: UsageView,
  drivers: DriversView,
  patterns: PatternsView,
  channels: ChannelsView,
  budgets: BudgetsView,
  waste: WasteView,
  attribution: AttributionView,
  trust: TrustView,
  explore: ExploreView,
  ask: AskView,
}

/** Which model providers the data agent can call on this deployment (from the server). */
export type Providers = { anthropic: boolean; openai: boolean }

/** The dashboard once its data is in; until then `children`, the page's skeleton. */
export function Dashboard({ providers, children }: { providers: Providers; children: ReactNode }) {
  const recent = useRecent()
  return recent ? <Loaded recent={recent} providers={providers} /> : children
}

function Loaded({ recent, providers }: { recent: Recent; providers: Providers }) {
  const params = useSearchParams()
  const pathname = usePathname()
  const filters = readFilters(new URLSearchParams(params.toString()))
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const earliest = recent.firstDay || today // no first day when there is no data
  const latest = recent.spend.at(-1)?.d ?? earliest // rows are in day order
  const win = window(filters.range, latest, earliest)
  const cmp = comparison(win, filters.compare)

  // The last two months answer the default views, and faster than two years of rows would. The whole
  // history is for windows that start before them, or a filter on an app they don't have (its name).
  const inRecent = (app: string) => recent.spend.some((r) => r.app === app)
  const needsHistory =
    filters.view !== "ask" &&
    (win[0] < recent.since || cmp[0] < recent.since || !(filters.dims.app ?? []).every(inRecent))
  const whole = useWhole(needsHistory)
  const waiting = needsHistory && !whole
  const rows = whole ?? recent
  const data = filters.attr === "current" ? underTodaysOrg(rows) : rows

  const setMany = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k)
      else next.set(k, v)
    }
    // Filters only re-slice data already in the browser: change the URL in place (Next keeps
    // useSearchParams in sync with the History API) rather than a server round trip that would
    // re-send the whole dataset.
    globalThis.history.replaceState(null, "", `${pathname}?${next.toString()}`)
  }
  const set = (k: string, v: string | null) => setMany({ [k]: v })
  /**
   * Click-to-filter from a chart, row or list: filters to the clicked values, and clicking the same
   * thing again (every one of its dimensions already filtered to exactly that value) removes them.
   */
  const pick = (changes: Partial<Record<Dimension, string | null>>) => {
    const entries = Object.entries(changes) as [Dimension, string | null][]
    const set_ = entries.filter(([, v]) => v)
    const already =
      set_.length > 0 &&
      set_.every(([d, v]) => {
        const cur = filters.dims[d]
        return cur?.length === 1 && cur[0] === v
      })
    setMany(Object.fromEntries(entries.map(([d, v]) => [d, already ? null : v])))
  }
  const props: ViewProps = { data, filters, win, cmp, latest, set, setMany, pick, providers }
  const Active = VIEW_COMPONENT[filters.view]

  const failing = recent.dq.filter((c) => c.status === "fail").length
  const warning = recent.dq.filter((c) => c.status === "warn").length
  const stale = recent.health.filter((h) => h.status === "stale").length
  const freshest =
    recent.health
      .filter((h) => h.kind === "data")
      .map((h) => h.lastAt)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null
  const [menuOpen, setMenuOpen] = useState(false)
  /** A view is another slice of the same data: push it into history without a server round trip. */
  const go = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return // new tab etc.
    e.preventDefault()
    globalThis.history.pushState(null, "", href)
    setMenuOpen(false)
  }
  const viewHref = (v: View) => {
    const next = new URLSearchParams(params.toString())
    if (v === "overview") next.delete("view")
    else next.set("view", v)
    return `${pathname}?${next.toString()}`
  }

  const nav = (
    <nav aria-label="Views" className="flex flex-col gap-6 overflow-y-auto px-4 pb-4">
      {NAV.map((section) => (
        <div key={section.name}>
          <p className="px-3 pb-1.5 text-[12px] text-muted-foreground">{section.name}</p>
          <ul className="flex flex-col gap-0.5">
            {section.views.map((key) => {
              const on = filters.view === key
              return (
                <li key={key}>
                  <Link
                    href={viewHref(key)}
                    scroll={false}
                    // go() changes the view in the browser: a prefetch would never be used, and every
                    // link would send one again each time a filter changes.
                    prefetch={false}
                    onClick={(e) => go(e, viewHref(key))}
                    {...(key === "ask" && { onPointerEnter: loadAsk, onFocus: loadAsk })}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center rounded-lg px-3 text-[14px] text-foreground outline-none transition-colors hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      on && "bg-secondary font-semibold hover:bg-secondary",
                    )}
                  >
                    {VIEWS[key]}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
  const brand = (
    <div className="flex items-center gap-2.5">
      <Mark />
      <div className="text-[16px] leading-tight tracking-[-0.02em]">
        <span className="font-semibold">Helias</span>{" "}
        <span className="text-muted-foreground">AI spend</span>
      </div>
    </div>
  )
  // The last day with mock lines, per provider. The mock traffic is rolled forward hourly, so it
  // normally reaches the newest day; "through <date>" shows only while a provider lags behind.
  const mockThrough = recent.mock.map((m) => m.through).sort()
  const mockCurrent = mockThrough.length > 0 && (mockThrough[0] as string) >= addDays(latest, -1)
  // Checks show only when something needs attention (badges are for exceptions).
  const checks = failing
    ? { tone: "bad" as const, text: `${failing} quality check${failing > 1 ? "s" : ""} failing` }
    : warning || stale
      ? {
          tone: "warn" as const,
          text: [
            warning && `${warning} check warning${warning > 1 ? "s" : ""}`,
            stale && `${stale} stale`,
          ]
            .filter(Boolean)
            .join(" · "),
        }
      : null

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <aside className="hidden border-r border-border bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
          <div className="px-7 pb-8 pt-8">{brand}</div>
          {nav}
          <div className="mt-auto px-7 pb-6 pt-2 text-[12px] text-muted-foreground">
            Billed US dollars
          </div>
        </aside>

        <div className="min-w-0">
          <header className="page-x flex flex-wrap items-end justify-between gap-x-8 gap-y-3 pb-5 pt-6 lg:pt-8">
            <div className="flex items-center gap-2">
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-ml-2 lg:hidden"
                    aria-label="Open views"
                  >
                    <Menu className="size-5" aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 gap-6 bg-sidebar p-0">
                  <SheetHeader className="px-7 pt-7 pb-0">
                    <SheetTitle className="sr-only">Views</SheetTitle>
                    {brand}
                  </SheetHeader>
                  {nav}
                </SheetContent>
              </Sheet>
              <h1 className="text-display">{VIEWS[filters.view]}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
              <Updated at={freshest} />
              {mockThrough.length > 0 && (
                <span
                  title={
                    mockCurrent
                      ? "Each provider's lines are mock traffic, generated hourly from January 2025 to now, plus the real test traffic since December 2026 (cents a day)."
                      : `Days up to these dates are mock data: ${recent.mock
                          .map((m) => `${channelLabel(m.provider)} ${dayLabel(m.through)}`)
                          .join(", ")}`
                  }
                >
                  {mockCurrent
                    ? "Mock data, updated hourly"
                    : `Mock data through ${dayLabel(mockThrough.at(-1) as string)}`}
                </span>
              )}
              {checks &&
                (filters.view === "trust" ? (
                  <Status {...checks} />
                ) : (
                  <Link
                    href={viewHref("trust")}
                    scroll={false}
                    prefetch={false}
                    onClick={(e) => go(e, viewHref("trust"))}
                    className="group/status -my-1.5 -mr-1 flex items-center gap-0.5 rounded-md py-1.5 pl-1 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Status {...checks} />
                    <ChevronRight
                      className="size-4 text-muted-foreground group-hover/status:text-foreground"
                      aria-hidden
                    />
                  </Link>
                ))}
            </div>
          </header>
          {data.error && (
            <div className="page-x pb-5">
              <Alert variant="destructive">
                <AlertTriangle aria-hidden />
                <AlertTitle>Live data couldn't be loaded</AlertTitle>
                <AlertDescription>
                  {data.error}. Nothing is shown rather than zeros.
                </AlertDescription>
              </Alert>
            </div>
          )}
          {filters.view !== "ask" && <FilterBar {...props} />}
          <main id="main" className="page-x pb-20 pt-8">
            {waiting ? <ViewSkeleton view={filters.view} /> : <Active {...props} />}
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}

const NAV: { name: string; views: View[] }[] = [
  { name: "Spend", views: ["overview", "breakdown", "drivers", "patterns", "budgets"] },
  { name: "Usage & price", views: ["usage", "channels"] },
  { name: "Governance", views: ["waste", "attribution", "trust"] },
  { name: "Tools", views: ["ask", "explore"] },
]

/**
 * Freshness in the viewer's own clock and zone. Apart from the dashboard, so that the clock's tick
 * renders this line again and not every chart. Until the clock is known the same text is laid out
 * invisibly, so nothing moves when it fills in.
 */
function Updated({ at }: { at: string | null }) {
  const now = useNow()
  if (!at || !now) return <span className="invisible">Updated 00:00 AM EST · 00m ago</span>
  return (
    <span title={`Latest provider data landed ${localTime(at)}`}>
      Updated {localClock(at)} {localDayZone(at).split(", ")[1] ?? ""} · {ago(at, now)}
    </span>
  )
}

function Status({ tone, text, title }: { tone: "warn" | "bad"; text: string; title?: string }) {
  return (
    <span className="flex items-center gap-1.5 text-foreground" title={title}>
      <span
        aria-hidden
        className={cn("size-2 rounded-full", tone === "warn" ? "bg-chart-3" : "bg-brand")}
      />
      {text}
    </span>
  )
}

/** The product's mark: the six channels as one ring, a segment each, on the accent (as in app/icon.svg). */
function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" className="fill-brand" />
      <circle
        cx="16"
        cy="16"
        r="8"
        fill="none"
        stroke="white"
        strokeWidth="3.6"
        strokeDasharray="6.18 2.2"
        transform="rotate(-90 16 16)"
      />
    </svg>
  )
}
