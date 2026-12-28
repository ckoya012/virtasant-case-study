import { useState } from "react"
import { Logo } from "@/components/logo"
import { Hint, Section, Tap } from "@/components/section"
import {
  AI_SPEND_USD,
  FIXED,
  FIXED_USD,
  type Part,
  TENFOLD_USD,
  VARIABLE,
  VARIABLE_USD,
  YEAR_USD,
} from "@/data/cost"
import { cn } from "@/lib/utils"

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`
const about = (v: number, to: number) => usd(Math.round(v / to) * to)
const MAX = Math.max(...[...FIXED, ...VARIABLE].map((p) => p.usd))

/** One part of the bill. Clicking it shows the sum behind the figure. */
function Line({ part, open, onToggle }: { part: Part; open: boolean; onToggle: () => void }) {
  const id = `cost-${part.name.replace(/\W+/g, "-").toLowerCase()}`
  return (
    <li className="border-b border-hm-stone last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="group grid w-full grid-cols-[1.75rem_minmax(0,1fr)_auto_1.5rem] items-center gap-x-4 gap-y-2 py-3.5 text-left md:grid-cols-[1.75rem_14rem_minmax(0,1fr)_4rem_1.5rem]"
      >
        <Logo name={part.logo} className="size-7" />
        <span className="font-semibold leading-snug group-hover:text-hm-red">{part.name}</span>
        <span className="max-md:order-last max-md:col-span-4" aria-hidden>
          <span
            className={cn("block h-4", open ? "bg-hm-red" : "bg-hm-ink")}
            style={{ width: `${(part.usd / MAX) * 100}%` }}
          />
        </span>
        <span className="figure text-right h4">{usd(part.usd)}</span>
        <Tap open={open} />
      </button>
      <div id={id} hidden={!open} className="pb-5 md:pl-11">
        <p className="max-w-xl leading-snug">{part.how}</p>
        {part.split && (
          <dl className="mt-3 max-w-xl">
            {part.split.map(([name, v]) => (
              <div key={name} className="flex justify-between gap-6 py-1">
                <dt>{name}</dt>
                <dd className="font-semibold tabular-nums">{v < 1 ? "under $1" : usd(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  )
}

function Group({
  title,
  total,
  parts,
  open,
  onToggle,
}: {
  title: string
  total: number
  parts: Part[]
  open: string | null
  onToggle: (name: string) => void
}) {
  return (
    <div className="not-first:mt-12">
      <h3 className="flex items-baseline justify-between gap-6 border-b-2 border-hm-ink pb-2 pr-10">
        <span className="display h4">{title}</span>
        <span className="figure h4">{usd(total)}</span>
      </h3>
      <ul>
        {parts.map((p) => (
          <Line key={p.name} part={p} open={open === p.name} onToggle={() => onToggle(p.name)} />
        ))}
      </ul>
    </div>
  )
}

export function Cost() {
  const [open, setOpen] = useState<string | null>(null)
  const toggle = (name: string) => setOpen((o) => (o === name ? null : name))
  const hosting = FIXED.slice(0, 3).reduce((s, p) => s + p.usd, 0) / YEAR_USD
  const growth: [string, number][] = [
    ["Today", YEAR_USD],
    ["Ten times the processing", TENFOLD_USD],
  ]
  return (
    <Section
      id="cost"
      title="What it costs to run"
      lede="One year on AWS, from what is running in my account today."
      tone="sand"
    >
      <div className="grid gap-x-8 gap-y-16 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-5">
          <p className="figure -ml-[0.03em] whitespace-nowrap text-[clamp(5.5rem,13vw,14rem)] leading-[0.8]!">
            {about(YEAR_USD, 50)}
          </p>
          <p className="display mt-[max(1.75rem,3.2vw)] text-[2.25rem] md:text-[3rem]">
            a year, or {about(YEAR_USD / 12, 10)} a month
          </p>
          <p className="mt-5 max-w-md text-lg leading-snug">
            That is {((YEAR_USD / AI_SPEND_USD) * 100).toFixed(1)}% of the{" "}
            {about(AI_SPEND_USD, 1000)} Helias spends on AI in a year, using the mock history.{" "}
            {hosting > 0.47 && hosting < 0.53 ? "Half" : `${Math.round(hosting * 100)}%`} of it
            keeps the dashboard online.
          </p>

          <h3 className="display h3 mt-16">If Helias grows</h3>
          <dl className="part-body max-w-lg space-y-5">
            {growth.map(([name, v]) => (
              <div key={name}>
                <dt className="flex items-baseline justify-between gap-6 font-semibold">
                  {name} <span className="figure h4">{about(v, 50)}</span>
                </dt>
                <dd className="mt-2 flex h-6" aria-hidden>
                  <span
                    className="bg-hm-ink"
                    style={{ width: `${(FIXED_USD / TENFOLD_USD) * 100}%` }}
                  />
                  <span
                    className="bg-hm-red"
                    style={{ width: `${((v - FIXED_USD) / TENFOLD_USD) * 100}%` }}
                  />
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
            <span className="flex items-center gap-2">
              <span className="size-3.5 bg-hm-ink" aria-hidden /> Always on
            </span>
            <span className="flex items-center gap-2">
              <span className="size-3.5 bg-hm-red" aria-hidden /> Moves with the data
            </span>
          </p>
          <p className="mt-4 max-w-md leading-snug">
            The always-on parts stay the same. This assumes everything else costs ten times more.
          </p>
        </div>

        <div className="min-w-0 lg:col-span-7">
          <Hint>Interactive: click a part to see how I worked it out.</Hint>
          <Group title="Always on" total={FIXED_USD} parts={FIXED} open={open} onToggle={toggle} />
          <Group
            title="Moves with the data"
            total={VARIABLE_USD}
            parts={VARIABLE}
            open={open}
            onToggle={toggle}
          />
          <p className="note max-w-2xl leading-snug">
            AWS prices and usage on 28 December 2026, before tax. CloudFront, EventBridge, SNS, SQS
            and Glue stay inside AWS's free allowance. The AI behind the chat is extra, capped at
            $20 a month.
          </p>
        </div>
      </div>
    </Section>
  )
}
