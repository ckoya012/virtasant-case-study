import { AS_OF } from "@/data/lake";
import { Answers } from "@/sections/answers";
import { Problem, Proposal } from "@/sections/hero";
import { Live } from "@/sections/live";
import { DataModel } from "@/sections/model";
import { Decisions, Watch } from "@/sections/next";
import { Owners } from "@/sections/owners";
import { Sources } from "@/sections/sources";
import { Trust } from "@/sections/trust";

/** In the order of the talk: the problem, the design from data to tables, the answers, then why to believe them. */
const NAV = [
  ["top", "Problem"],
  ["architecture", "Architecture"],
  ["live", "In AWS"],
  ["sources", "Sources"],
  ["model", "Data model"],
  ["owners", "Attribution"],
  ["answers", "Answers"],
  ["trust", "Data checks"],
  ["watch", "Risks"],
  ["decisions", "Decisions"],
] as const;

export default function App() {
  return (
    <>
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-hm-red focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <nav aria-label="Sections" className="no-print sticky top-0 z-40 bg-white">
        <div className="wrap flex h-14 items-center gap-8">
          <a href="#top" className="text-xl font-bold tracking-tight text-hm-red">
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
        <Proposal />
        <Live />
        <Sources />
        <DataModel />
        <Owners />
        <Answers />
        <Trust />
        <Watch />
        <Decisions />
      </main>
      <footer className="bg-hm-red py-16 text-white">
        <div className="wrap flex flex-wrap items-end justify-between gap-8">
          <p className="display text-5xl md:text-7xl">Helias AI spend</p>
          <p className="max-w-sm">
            Virtasant case study by Charita Koya. Helias is a fictional retailer. Figures were read from the lake on {AS_OF}. Nearly all are mock history; real spend so far is under $1.
          </p>
        </div>
      </footer>
    </>
  );
}
