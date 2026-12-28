import { useState } from "react";
import { Answers } from "@/sections/answers";
import { Cost } from "@/sections/cost";
import { Problem, Proposal } from "@/sections/hero";
import { Live } from "@/sections/live";
import { DataModel } from "@/sections/model";
import { Decisions, Watch } from "@/sections/next";
import { Owners } from "@/sections/owners";
import { Sources } from "@/sections/sources";
import { showRows, Tables } from "@/sections/tables";
import { Trust } from "@/sections/trust";

/** In the order of the talk: the problem, the design from data to tables, the answers, then why to believe them. */
const NAV = [
  ["top", "Problem"],
  ["architecture", "Architecture"],
  ["live", "In AWS"],
  ["sources", "Sources"],
  ["model", "Data model"],
  ["tables", "Lineage"],
  ["owners", "Attribution"],
  ["answers", "Answers"],
  ["trust", "Data checks"],
  ["cost", "Cost"],
  ["watch", "Risks"],
  ["decisions", "Decisions"],
] as const;

export default function App() {
  // Shared, so a layer in the architecture diagram can open its table in Data lineage.
  const [table, setTable] = useState<string | null>("spend_daily");
  const openTable = (id: string) => {
    setTable(id);
    showRows();
  };
  return (
    <>
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-hm-red focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <nav aria-label="Sections" className="no-print sticky top-0 z-40 bg-white">
        <div className="wrap flex h-14 items-center gap-8">
          <a href="#top" className="display text-[1.75rem] text-hm-red">
            Helias
          </a>
          <ul className="flex gap-6 overflow-x-auto [scrollbar-width:none]">
            {NAV.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="block whitespace-nowrap py-4 text-[15px] font-medium hover:text-hm-red">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <main>
        <Problem />
        <Proposal onOpenTable={openTable} />
        <Live />
        <Sources />
        <DataModel />
        <Tables sel={table} onPick={(id) => (id === table ? setTable(null) : openTable(id))} />
        <Owners />
        <Answers />
        <Trust />
        <Cost />
        <Watch />
        <Decisions />
      </main>
      <footer className="bg-hm-sand pb-10 pt-16">
        <div className="wrap flex flex-wrap items-end justify-between gap-x-12 gap-y-8">
          <p className="display text-[clamp(3.5rem,11vw,12rem)] leading-[0.85]">Helias AI spend</p>
          <p className="max-w-sm leading-snug">
            Case study by Charita Koya. The data is backfilled for 24 months with mock data, alongside recent live generated data.
          </p>
        </div>
      </footer>
    </>
  );
}
