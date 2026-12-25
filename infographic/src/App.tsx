import { useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Architecture } from "@/sections/architecture";
import { Attribution } from "@/sections/attribution";
import { Decisions } from "@/sections/decisions";
import { Drivers } from "@/sections/drivers";
import { Gallery } from "@/sections/gallery";
import { Growth } from "@/sections/growth";
import { Hero } from "@/sections/hero";
import { DataModel } from "@/sections/model";
import { Models } from "@/sections/models";
import { Org } from "@/sections/org";
import { Sources } from "@/sections/sources";
import { Trust } from "@/sections/trust";
import { Watchouts } from "@/sections/watchouts";

const NAV = [
  ["sources", "Sources"],
  ["architecture", "Architecture"],
  ["model", "Data model"],
  ["org", "Org & naming"],
  ["attribution", "Attribution"],
  ["same-model", "Same model"],
  ["trust", "Trust"],
  ["drivers", "Drivers"],
  ["dashboard", "Dashboard"],
  ["decisions", "Decisions"],
  ["watchouts", "Watch-outs"],
  ["growth", "Growth"],
] as const;

export default function App() {
  const [active, setActive] = useState<string>("");
  return (
    <TooltipProvider delayDuration={150}>
      <a href="#sources" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-hm-red focus:px-3 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <nav aria-label="Sections" className="no-print sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center gap-6 px-6">
          <a href="#top" className="flex shrink-0 items-center gap-2 py-3 font-bold tracking-tight">
            <span className="grid size-6 place-items-center bg-hm-red font-mono text-[11px] text-white">AI</span>
            Helias
          </a>
          <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
            {NAV.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  onClick={() => setActive(id)}
                  aria-current={active === id ? "true" : undefined}
                  className="block whitespace-nowrap border-b-2 border-transparent px-2 py-3.5 text-sm text-muted-foreground transition-colors hover:text-hm-ink aria-[current=true]:border-hm-red aria-[current=true]:text-hm-ink"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <Hero />
      <main>
        <Sources />
        <Architecture />
        <DataModel />
        <Org />
        <Attribution />
        <Models />
        <Trust />
        <Drivers />
        <Gallery />
        <Decisions />
        <Watchouts />
        <Growth />
      </main>
      <footer className="bg-hm-ink py-12 text-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-end justify-between gap-6 px-6">
          <div>
            <p className="text-3xl font-bold">
              Helias AI spend<span className="text-hm-red">.</span>
            </p>
            <p className="mt-1 text-sm text-white/60">Virtasant case study · Charita Koya · December 2026</p>
          </div>
          <p className="max-w-md text-sm text-white/60">Helias is fictional. The clouds, bills, names and pipeline are real. No account identifiers in this page.</p>
        </div>
      </footer>
    </TooltipProvider>
  );
}
