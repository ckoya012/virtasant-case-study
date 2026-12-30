import { useCallback, useState } from "react"
import { cn } from "@/lib/utils"
import { Answers } from "@/sections/answers"
import { Cost } from "@/sections/cost"
import { Problem, Proposal } from "@/sections/hero"
import { Live } from "@/sections/live"
import { CostLine, DataModel } from "@/sections/model"
import { Decisions } from "@/sections/decisions"
import { Watch } from "@/sections/next"
import { Owners } from "@/sections/owners"
import { Sources } from "@/sections/sources"
import { showRows, Tables } from "@/sections/tables"
import { Trust } from "@/sections/trust"

/** In the order of the talk: the problem, what the providers send, the design from data to tables, the answers, then why to believe them. */
const NAV = [
  ["top", "Problem"],
  ["sources", "Sources"],
  ["architecture", "Architecture"],
  ["live", "In AWS"],
  ["cost-line", "Cost line"],
  ["tables", "Lineage"],
  ["model", "Data model"],
  ["owners", "Attribution"],
  ["answers", "Answers"],
  ["trust", "Data checks"],
  ["cost", "Cost"],
  ["watch", "Risks"],
  ["decisions", "Decisions"],
] as const

/** The page's menu. The section being read is marked, as a chosen provider is: four pixels of red under it. */
function Menu() {
  const [here, setHere] = useState("top")
  const watch = useCallback((list: HTMLUListElement | null) => {
    if (!list) return
    // A line a quarter of the way down the window: the section that crosses it is the one being read.
    const seen = new IntersectionObserver(
      (entries) => {
        const id = entries.findLast((e) => e.isIntersecting)?.target.id
        if (!id) return
        setHere(id)
        // On a phone the menu is wider than the screen, so it follows the page.
        const link = list.querySelector<HTMLElement>(`a[href="#${id}"]`)
        if (link)
          list.scrollTo({ left: link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2 })
      },
      { rootMargin: "-25% 0px -75% 0px" },
    )
    for (const [id] of NAV) {
      const section = document.getElementById(id)
      if (section) seen.observe(section)
    }
    return () => seen.disconnect()
  }, [])
  return (
    <nav aria-label="Sections" className="no-print sticky top-0 z-40 bg-white">
      <div className="wrap flex h-14 items-center gap-8">
        <a href="#top" className="display h4 text-hm-red">
          Helias
        </a>
        <ul ref={watch} className="relative flex gap-6 overflow-x-auto [scrollbar-width:none]">
          {NAV.map(([id, label]) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={here === id ? "location" : undefined}
                className={cn(
                  "flex h-14 items-center whitespace-nowrap border-y-4 border-transparent text-sm font-medium hover:text-hm-red",
                  here === id && "border-b-hm-red",
                )}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}

export default function App() {
  // Shared, so a layer in the architecture diagram can open its table in Data lineage.
  const [table, setTable] = useState<string | null>("spend_daily")
  const openTable = (id: string) => {
    setTable(id)
    showRows()
  }
  return (
    <>
      <a
        href="#top"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-hm-red focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <Menu />
      <main>
        <Problem />
        <Sources />
        <Proposal onOpenTable={openTable} />
        <Live />
        <CostLine />
        <Tables sel={table} onPick={(id) => (id === table ? setTable(null) : openTable(id))} />
        <DataModel />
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
            Case study by Charita Koya. The data is backfilled for 24 months with mock data,
            alongside recent live generated data.
          </p>
        </div>
      </footer>
    </>
  )
}
