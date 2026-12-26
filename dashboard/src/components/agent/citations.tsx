"use client";

import { BookOpenIcon, DatabaseIcon, QuoteIcon } from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import type { ToolDetails } from "@/lib/agent/catalog";
import { Sql } from "./tool-call";

/** What a citation points at: a query and its result, or passages of the data dictionary. */
export type Source = ToolDetails & { cite: number };

function describe(s: Source): string {
  if (s.kind === "sql")
    return `${s.tables?.join(", ") || "snapshot"} · ${s.rowCount} row${s.rowCount === 1 ? "" : "s"}`;
  return s.passages?.map((p) => p.heading).join(" · ") ?? "data dictionary";
}

function SourceBody({ s }: { s: Source }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm font-medium">{s.title}</div>
      <div className="text-xs text-muted-foreground">{describe(s)}</div>
      {s.sql && <Sql code={s.sql} />}
      {s.kind === "docs" && s.passages?.[0] && (
        <p className="line-clamp-6 text-xs leading-relaxed text-muted-foreground">
          {s.passages[0].text.replace(/^#+ .+\n/, "")}
        </p>
      )}
    </div>
  );
}

/** Inline Citation (AI Elements): [n] in the answer, opening its source on hover or focus. */
export function Citation({ n, source }: { n: number; source: Source | undefined }) {
  if (!source) return <span>[{n}]</span>;
  return (
    <HoverCard openDelay={10} closeDelay={120}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className="mx-0.5 inline-flex h-[1.15em] min-w-[1.4em] translate-y-[-0.1em] items-center justify-center rounded-[5px] bg-primary/10 px-1 align-middle text-[0.72em] font-semibold text-primary tabular-nums outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Source ${n}: ${source.title}`}
        >
          {n}
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-96 max-w-[90vw]">
        <SourceBody s={source} />
      </HoverCardContent>
    </HoverCard>
  );
}

/** Sources (AI Elements): every query and passage the answer cites, listed once it is complete. */
export function Sources({ sources }: { sources: Source[] }) {
  if (!sources.length) return null;
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <QuoteIcon />
            </TraceIcon>
            <TraceTitle>
              {sources.length} source{sources.length === 1 ? "" : "s"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ol className="flex flex-col gap-3 pt-1">
            {sources.map((s) => (
              <li key={s.cite} className="flex gap-2">
                <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-primary/10 text-[11px] font-semibold text-primary">
                  {s.cite}
                </span>
                <div className="min-w-0 flex-1">
                  <TraceLine>
                    <TraceIcon>{s.kind === "sql" ? <DatabaseIcon /> : <BookOpenIcon />}</TraceIcon>
                    <TraceTitle className="text-foreground">{s.title}</TraceTitle>
                    <TraceDescription>{describe(s)}</TraceDescription>
                  </TraceLine>
                  {s.sql && (
                    <div className="mt-1.5">
                      <Sql code={s.sql} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
