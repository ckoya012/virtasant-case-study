"use client";

import {
  AlertTriangle,
  CalendarDays,
  Gauge,
  type LucideIcon,
  Menu,
  MessageSquareText,
  PieChart,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  Table2,
  Tags,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type MouseEvent, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { decode } from "@/lib/columnar";
import { withAttribution } from "@/lib/cube";
import type { Payload } from "@/lib/dataset";
import { comparison, type Filters, readFilters, VIEWS, type View, window } from "@/lib/filters";
import { ago, channelLabel, dayLabel, localClock, localDayZone, localTime } from "@/lib/format";
import type { Dataset, Dimension } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { FilterBar } from "./filter-bar";
import { AskView } from "./views/ask";
import { AttributionView } from "./views/attribution";
import { BreakdownView } from "./views/breakdown";
import { BudgetsView } from "./views/budgets";
import { ChannelsView } from "./views/channels";
import { DriversView } from "./views/drivers";
import { ExploreView } from "./views/explore";
import { OverviewView } from "./views/overview";
import { PatternsView } from "./views/patterns";
import { TrustView } from "./views/trust";
import { UsageView } from "./views/usage";
import { WasteView } from "./views/waste";

export interface ViewProps {
  data: Dataset;
  filters: Filters;
  /** The selected window and its comparison window, inclusive ISO dates. */
  win: [string, string];
  cmp: [string, string];
  latest: string;
  set: (key: string, value: string | null) => void;
  setMany: (changes: Record<string, string | null>) => void;
  /** Filter to these values, or clear them when they are already the filter (click again to undo). */
  pick: (changes: Partial<Record<Dimension, string | null>>) => void;
  providers: Providers;
}

const VIEW_COMPONENT: Record<View, (p: ViewProps) => React.ReactNode> = {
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
};

/** Decoded once per payload: the payload never changes while filters do, and decoding two years
 * of rows took longer than the rest of a re-render. (The compiler's memo doesn't hold across the
 * re-renders a URL change causes, so this is cached explicitly.) */
const decoded = new WeakMap<Payload, Dataset>();
function toDataset(p: Payload): Dataset {
  const hit = decoded.get(p);
  if (hit) return hit;
  const d = decodeDataset(p);
  decoded.set(p, d);
  return d;
}

function decodeDataset(p: Payload): Dataset {
  const t = p.tables;
  return {
    loadedAt: p.loadedAt,
    ...(p.error ? { error: p.error } : {}),
    spend: decode(t.spend),
    usage: decode(t.usage),
    unit: decode(t.unit),
    monthly: decode(t.monthly),
    budget: decode(t.budget),
    recon: decode(t.recon),
    dq: decode(t.dq),
    health: decode(t.health),
    closes: decode(t.closes),
    restatements: decode(t.restatements),
    mock: decode(t.mock),
  };
}

/** Which model providers the data agent can call on this deployment (from the server). */
export type Providers = { anthropic: boolean; openai: boolean };

export function Dashboard({ payload, providers }: { payload: Payload; providers: Providers }) {
  const now = useNow();
  const raw = toDataset(payload);
  const params = useSearchParams();
  const pathname = usePathname();
  const filters = readFilters(new URLSearchParams(params.toString()));
  const data: Dataset = {
    ...raw,
    spend: withAttribution(raw.spend, filters.attr),
    usage: withAttribution(raw.usage, filters.attr),
  };

  const dates = raw.spend.map((r) => r.d).sort();
  const earliest = dates[0] ?? new Date().toISOString().slice(0, 10);
  const latest = dates.at(-1) ?? earliest;
  const win = window(filters.range, latest, earliest);
  const cmp = comparison(win, filters.compare);

  const setMany = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    // Filters only re-slice data already in the browser: change the URL in place (Next keeps
    // useSearchParams in sync with the History API) rather than a server round trip that would
    // re-send the whole dataset.
    globalThis.history.replaceState(null, "", `${pathname}?${next.toString()}`);
  };
  const set = (k: string, v: string | null) => setMany({ [k]: v });
  /**
   * Click-to-filter from a chart, row or list: filters to the clicked values, and clicking the same
   * thing again (every one of its dimensions already filtered to exactly that value) removes them.
   */
  const pick = (changes: Partial<Record<Dimension, string | null>>) => {
    const entries = Object.entries(changes) as [Dimension, string | null][];
    const set_ = entries.filter(([, v]) => v);
    const already =
      set_.length > 0 &&
      set_.every(([d, v]) => {
        const cur = filters.dims[d];
        return cur?.length === 1 && cur[0] === v;
      });
    setMany(Object.fromEntries(entries.map(([d, v]) => [d, already ? null : v])));
  };
  const props: ViewProps = { data, filters, win, cmp, latest, set, setMany, pick, providers };
  const Active = VIEW_COMPONENT[filters.view];

  const failing = raw.dq.filter((c) => c.status === "fail").length;
  const warning = raw.dq.filter((c) => c.status === "warn").length;
  const stale = raw.health.filter((h) => h.status === "stale").length;
  const freshest =
    raw.health
      .filter((h) => h.kind === "data")
      .map((h) => h.lastAt)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  /** A view is another slice of the same data: push it into history without a server round trip. */
  const go = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // new tab etc.
    e.preventDefault();
    globalThis.history.pushState(null, "", href);
    setMenuOpen(false);
  };
  const viewHref = (v: View) => {
    const next = new URLSearchParams(params.toString());
    if (v === "overview") next.delete("view");
    else next.set("view", v);
    return `${pathname}?${next.toString()}`;
  };

  const nav = (
    <nav aria-label="Views" className="flex flex-col gap-5 px-3">
      {NAV.map((section) => (
        <div key={section.name}>
          <p className="px-2 pb-1 text-[11px] font-semibold text-muted-foreground">{section.name}</p>
          <ul className="flex flex-col gap-px">
            {section.views.map((key) => {
              const on = filters.view === key;
              const Icon = ICON[key];
              return (
                <li key={key}>
                  <Link
                    href={viewHref(key)}
                    scroll={false}
                    onClick={(e) => go(e, viewHref(key))}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-foreground/85 outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-ring",
                      on && "bg-black/[0.06] font-medium text-foreground",
                    )}
                  >
                    <Icon
                      className={cn("size-4 shrink-0", on ? "text-primary" : "text-muted-foreground")}
                      aria-hidden
                    />
                    {VIEWS[key]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
  const brand = (
    <div className="flex items-center gap-2.5">
      <Mark />
      <div className="text-[13px] font-semibold leading-tight">Helias AI spend</div>
    </div>
  );
  // Freshness in the viewer's own clock and zone. Until the clock is known (server render and
  // hydration) the same text is laid out invisibly, so nothing moves when it fills in.
  const updated =
    freshest && now
      ? `Updated ${localClock(freshest)} ${localDayZone(freshest).split(", ")[1] ?? ""} · ${ago(freshest, now)}`
      : null;
  // Backfilled mock history ends on a different day per provider (the day before its first real line).
  const mockThrough = raw.mock.map((m) => m.through).sort();
  // Checks show only when something needs attention (badges are for exceptions).
  const checks = failing
    ? { tone: "bad" as const, text: `${failing} quality check${failing > 1 ? "s" : ""} failing` }
    : warning || stale
      ? {
          tone: "warn" as const,
          text: [warning && `${warning} check warning${warning > 1 ? "s" : ""}`, stale && `${stale} stale`]
            .filter(Boolean)
            .join(" · "),
        }
      : null;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <aside className="hidden border-r border-border/70 bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
          <div className="px-5 pb-6 pt-5">{brand}</div>
          {nav}
          <div className="mt-auto px-5 pb-5 text-[11px] text-muted-foreground">Billed US dollars</div>
        </aside>

        <div className="min-w-0">
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-6 pb-4 pt-6">
            <div className="flex items-start gap-2">
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-ml-2 mt-0.5 lg:hidden"
                    aria-label="Open views"
                  >
                    <Menu aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 gap-4 bg-sidebar p-0">
                  <SheetHeader className="px-5 pt-5">
                    <SheetTitle className="sr-only">Views</SheetTitle>
                    {brand}
                  </SheetHeader>
                  {nav}
                </SheetContent>
              </Sheet>
              <h1 className="text-display">{VIEWS[filters.view]}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
              <span
                title={freshest && now ? `Latest provider data landed ${localTime(freshest)}` : undefined}
              >
                {updated ?? <span className="invisible">Updated 00:00 AM EST · 00m ago</span>}
              </span>
              {mockThrough.length > 0 && (
                <span
                  title={`Days up to these dates are backfilled mock data, real data after: ${raw.mock
                    .map((m) => `${channelLabel(m.provider)} ${dayLabel(m.through)}`)
                    .join(", ")}`}
                >
                  Mock history through {dayLabel(mockThrough.at(-1) as string)}
                </span>
              )}
              {checks && <Status {...checks} />}
            </div>
          </header>
          {data.error && (
            <Alert variant="destructive" className="mx-6 mb-4 w-auto rounded-xl">
              <AlertTriangle aria-hidden />
              <AlertTitle>Live data couldn't be loaded</AlertTitle>
              <AlertDescription>{data.error}. Nothing is shown rather than zeros.</AlertDescription>
            </Alert>
          )}
          {filters.view !== "ask" && <FilterBar {...props} />}
          <main id="main" className="space-y-5 px-6 pb-16 pt-5">
            <Active {...props} />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}

const NAV: { name: string; views: View[] }[] = [
  { name: "Spend", views: ["overview", "breakdown", "drivers", "patterns", "budgets"] },
  { name: "Usage & price", views: ["usage", "channels"] },
  { name: "Governance", views: ["waste", "attribution", "trust"] },
  { name: "Tools", views: ["ask", "explore"] },
];
const ICON: Record<View, LucideIcon> = {
  overview: Gauge,
  breakdown: PieChart,
  drivers: TrendingUp,
  patterns: CalendarDays,
  budgets: Wallet,
  usage: Sparkles,
  channels: Scale,
  waste: Receipt,
  attribution: Tags,
  trust: ShieldCheck,
  explore: Table2,
  ask: MessageSquareText,
};
function Status({ tone, text, title }: { tone: "warn" | "bad"; text: string; title?: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground" title={title}>
      <span aria-hidden className={cn("size-2 rounded-full", tone === "warn" ? "bg-warn" : "bg-bad")} />
      {text}
    </span>
  );
}

/** The product's mark: six channels as one ring (one segment each), in the accent. */
function Mark() {
  const r = 9;
  const c = 2 * Math.PI * r;
  const seg = c / 6;
  return (
    <svg viewBox="0 0 24 24" className="size-7 shrink-0" aria-hidden>
      <rect width="24" height="24" rx="6.5" className="fill-primary" />
      <circle
        cx="12"
        cy="12"
        r={r - 3}
        fill="none"
        stroke="white"
        strokeWidth="2.4"
        strokeDasharray={`${(seg * (r - 3)) / r - 1.6} 1.6`}
        transform="rotate(-90 12 12)"
        strokeLinecap="butt"
      />
    </svg>
  );
}
