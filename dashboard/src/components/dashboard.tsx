"use client";

import { Activity, AlertTriangle, CheckCircle2, Database, FlaskConical, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipProvider } from "@/components/ui/tooltip";
import { decode } from "@/lib/columnar";
import { withAttribution } from "@/lib/cube";
import type { Payload } from "@/lib/dataset";
import { comparison, type Filters, readFilters, VIEWS, type View, window } from "@/lib/filters";
import { ago } from "@/lib/format";
import type { Dataset } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { Badge } from "./blocks";
import { FilterBar } from "./filter-bar";
import { AttributionView } from "./views/attribution";
import { BreakdownView } from "./views/breakdown";
import { BudgetsView } from "./views/budgets";
import { ChannelsView } from "./views/channels";
import { DriversView } from "./views/drivers";
import { ExploreView } from "./views/explore";
import { OverviewView } from "./views/overview";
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
}

const VIEW_COMPONENT: Record<View, (p: ViewProps) => React.ReactNode> = {
  overview: OverviewView,
  breakdown: BreakdownView,
  usage: UsageView,
  drivers: DriversView,
  channels: ChannelsView,
  budgets: BudgetsView,
  waste: WasteView,
  attribution: AttributionView,
  trust: TrustView,
  explore: ExploreView,
};

function toDataset(p: Payload): Dataset {
  const t = p.tables;
  return {
    source: p.source,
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
  };
}

export function Dashboard({ payload }: { payload: Payload }) {
  const now = useNow();
  const raw = toDataset(payload); // the compiler caches this per payload
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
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
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  const set = (k: string, v: string | null) => setMany({ [k]: v });
  const props: ViewProps = { data, filters, win, cmp, latest, set, setMany };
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
  const sourceHref = (s: "live" | "sample") => {
    const next = new URLSearchParams(params.toString());
    if (s === "sample") next.set("source", "sample");
    else next.delete("source");
    return `${pathname}?${next.toString()}`;
  };
  const viewHref = (v: View) => {
    const next = new URLSearchParams(params.toString());
    if (v === "overview") next.delete("view");
    else next.set("view", v);
    return `${pathname}?${next.toString()}`;
  };

  const nav = (
    <nav aria-label="Views" className="flex flex-col gap-0.5 px-2">
      {(Object.entries(VIEWS) as [View, string][]).map(([key, name]) => {
        const on = filters.view === key;
        return (
          <Button
            key={key}
            asChild
            variant="ghost"
            className={cn(
              "relative h-9 justify-start px-3 font-normal text-muted-foreground",
              on && "bg-secondary font-medium text-foreground",
            )}
          >
            <Link href={viewHref(key)} scroll={false} aria-current={on ? "page" : undefined}>
              {on && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand" />}
              {name}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
  const brand = (
    <div className="flex items-center gap-2.5">
      <div className="grid size-8 place-items-center rounded-sm bg-brand text-white">
        <Activity className="size-4" aria-hidden />
      </div>
      <div>
        <div className="text-sm font-semibold">Helias AI spend</div>
        <div className="text-xs text-muted-foreground">All channels, in USD</div>
      </div>
    </div>
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <aside className="hidden border-r bg-card lg:sticky lg:top-0 lg:block lg:h-dvh">
          <div className="px-4 py-4">{brand}</div>
          {nav}
        </aside>

        <div className="min-w-0">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-6 py-3">
            <div className="flex items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open views">
                    <Menu aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-64 gap-2 p-0">
                  <SheetHeader className="px-4 pt-4">
                    <SheetTitle className="sr-only">Views</SheetTitle>
                    {brand}
                  </SheetHeader>
                  {nav}
                </SheetContent>
              </Sheet>
              <h1 className="text-lg font-semibold">{VIEWS[filters.view]}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {data.source === "sample" ? (
                <Badge tone="warn">
                  <FlaskConical className="size-3" aria-hidden /> Sample data, not real spend
                </Badge>
              ) : (
                <Badge tone="info">
                  <Database className="size-3" aria-hidden /> Live gold tables · data{" "}
                  {now ? ago(freshest, now) : "…"}
                </Badge>
              )}
              {failing ? (
                <Badge tone="bad">
                  <AlertTriangle className="size-3" aria-hidden /> {failing} quality check
                  {failing > 1 ? "s" : ""} failing
                </Badge>
              ) : (
                <Badge tone={warning || stale ? "warn" : "good"}>
                  <CheckCircle2 className="size-3" aria-hidden /> Quality checks pass
                  {warning ? ` · ${warning} warning${warning > 1 ? "s" : ""}` : ""}
                  {stale ? ` · ${stale} stale` : ""}
                </Badge>
              )}
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={data.source}
                onValueChange={(v) =>
                  v && v !== data.source && router.push(sourceHref(v as "live" | "sample"), { scroll: false })
                }
                aria-label="Data source"
              >
                {(["live", "sample"] as const).map((s) => (
                  <ToggleGroupItem
                    key={s}
                    value={s}
                    className="px-2.5 text-xs capitalize data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    {s}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </header>
          {data.error && (
            <Alert variant="destructive" className="mx-6 mt-4 w-auto">
              <AlertTriangle aria-hidden />
              <AlertTitle>Live data couldn't be loaded</AlertTitle>
              <AlertDescription>
                {data.error}. Nothing is shown rather than zeros.{" "}
                <Link className="underline" href={sourceHref("sample")}>
                  Use sample data
                </Link>
                .
              </AlertDescription>
            </Alert>
          )}
          <FilterBar {...props} pending={pending} />
          <main
            id="main"
            className={cn("px-6 pb-12 pt-4 transition-opacity", pending && "opacity-60")}
            aria-busy={pending}
          >
            <Active {...props} />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
