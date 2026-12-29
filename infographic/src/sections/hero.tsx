import { Fragment } from "react"
import { ChannelLogo } from "@/components/logo"
import { CHANNELS } from "@/data/content"
import { BILL_LINES } from "@/data/lake"
import { Architecture } from "@/sections/architecture"

/** Leadership's questions from the brief, in the order sections/answers.tsx answers them. */
const QUESTIONS = [
  "What are we spending?",
  "Is usage driving it up?",
  "Which channel has the best price?",
  "Where is the waste?",
]

/** AWS writes its names without spaces, so let them wrap after a colon or an underscore. */
const breakable = (name: string) =>
  name.split(/(?<=[:_])/).map((part, i) => (
    <Fragment key={part + i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))

/** The talk opens here. Helias is a retailer, so its six AI bills are six till receipts, each with one line in the
 *  provider's own words and units (data/lake.ts BILL_LINES): nothing on them adds up. */
export function Problem() {
  return (
    <header id="top" className="bg-hm-sand pb-12 pt-8 md:pb-14 md:pt-10">
      <div className="wrap">
        <h1 className="display text-[13.5vw] leading-[0.88]! md:text-[min(calc((100vw-5rem)/10.4),9.9rem)]">
          Helias can't see its AI spend
        </h1>
        <div className="mt-8 flex flex-wrap items-baseline justify-between gap-x-10 gap-y-1 md:mt-10">
          <h2 className="display h4">Teams buy AI six ways</h2>
          <p>One line from each cost report</p>
        </div>
        <ul className="mt-4 grid grid-cols-2 items-start gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-6">
          {CHANNELS.map((c, i) => {
            const { bill } = BILL_LINES[c.id]
            return (
              <li
                key={c.id}
                className="receipt flex flex-col px-4 pb-7 pt-4"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <span className="flex items-center gap-3 font-semibold leading-tight max-md:min-h-10">
                  <ChannelLogo logo={c.logo} cloud={c.cloud} className="size-7" /> {c.name}
                </span>
                <span className="figure mt-5 whitespace-nowrap text-[1.55rem] sm:text-[1.75rem] min-[87.5rem]:text-[2.25rem]">
                  {bill.value}
                </span>
                <span className="mt-3 text-sm leading-snug [overflow-wrap:anywhere]">
                  {breakable(bill.name)}
                </span>
                <span className="mt-1 text-sm leading-snug">{bill.amount}</span>
              </li>
            )
          })}
        </ul>
        <div className="mt-9 grid gap-x-8 gap-y-6 md:mt-11 lg:grid-cols-12">
          <h2 className="display h4 lg:col-span-4">
            Finance gets monthly totals. Nobody can answer leadership
          </h2>
          <ul className="grid gap-x-8 gap-y-2 text-lg font-medium leading-snug sm:grid-cols-2 lg:col-span-8 xl:grid-cols-4">
            {QUESTIONS.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      </div>
    </header>
  )
}

export function Proposal({ onOpenTable }: { onOpenTable: (table: string) => void }) {
  return (
    <section
      id="architecture"
      aria-labelledby="architecture-title"
      className="pb-20 pt-14 md:pb-28 md:pt-16"
    >
      <div className="wrap">
        <div className="grid gap-x-8 gap-y-3 lg:grid-cols-12 lg:items-end">
          <h2 id="architecture-title" className="display h2 lg:col-span-8">
            Proposed architecture
          </h2>
          <p className="max-w-md text-lg leading-snug lg:col-span-4 lg:pb-1.5">
            All six cost and usage reports land in AWS and feed one dashboard.
          </p>
        </div>
        <div className="mt-5">
          <Architecture onOpenTable={onOpenTable} />
        </div>
      </div>
    </section>
  )
}
