import { ArrowRight, ArrowUpRight } from "lucide-react"
import type { CSSProperties, ReactNode } from "react"
import ask from "@/assets/dashboard/ask.webp"
import breakdown from "@/assets/dashboard/breakdown.webp"
import drivers from "@/assets/dashboard/drivers.webp"
import overview from "@/assets/dashboard/overview.webp"
import trust from "@/assets/dashboard/trust.webp"
import { Logo, type LogoName } from "@/components/logo"
import { Section, Shot } from "@/components/section"
import { channel } from "@/data/content"
import { BRIDGE, MONTHS, PRICES, SPLITS, USAGE, WASTE } from "@/data/lake"
import { cn } from "@/lib/utils"

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`
const k = (v: number) => `$${(v / 1000).toFixed(1)}K`

/** One question from the brief: the question and its answer on the left, the evidence on the right. */
function Answer({
  q,
  a,
  side,
  below,
  children,
}: {
  q: string
  a: string
  side?: ReactNode
  below?: ReactNode
  children: ReactNode
}) {
  return (
    <article className="grid gap-x-8 gap-y-8 border-t-2 border-hm-ink pb-16 pt-5 last:pb-0 md:pb-24 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <h3 className="text-lg">{q}</h3>
        <p className="display h3 mt-3">{a}</p>
        {side}
      </div>
      <div className="min-w-0 lg:col-span-8">{children}</div>
      {below && <div className="min-w-0 lg:col-span-12">{below}</div>}
    </article>
  )
}

const TOP = Math.max(...MONTHS.map((m) => m.direct + m.cloud))

/** Built from boxes, not a scaled drawing, so the labels stay readable on a phone. The last month names the colours. */
function Spend() {
  const last = MONTHS[MONTHS.length - 1]
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] gap-x-5 lg:grid-cols-[minmax(0,1fr)_9rem]"
      role="img"
      aria-label={`Monthly AI spend, 2026: ${MONTHS.map((m) => `${m.m} ${k(m.direct + m.cloud)}`).join(", ")}`}
    >
      <div className="flex gap-1.5 md:gap-3">
        {MONTHS.map((m, i) => {
          const end = i === 0 || i === MONTHS.length - 1
          return (
            <div key={m.m} className="min-w-0 flex-1 text-center">
              <div className="flex h-72 flex-col justify-end md:h-96">
                <span
                  className={cn(
                    "figure pb-2",
                    i === 0 && "self-start",
                    i === MONTHS.length - 1 && "self-end",
                    end ? "text-lg xl:text-[1.75rem]" : "text-lg text-hm-grey max-xl:hidden",
                  )}
                >
                  {k(m.direct + m.cloud)}
                </span>
                <span className="block bg-hm-red" style={{ height: `${(m.cloud / TOP) * 88}%` }} />
                <span className="block bg-hm-ink" style={{ height: `${(m.direct / TOP) * 88}%` }} />
              </div>
              {/* One letter on a phone, where eleven short names do not fit. */}
              <span className="mt-2 block text-sm">
                {m.m[0]}
                <span className="max-md:hidden">{m.m.slice(1)}</span>
              </span>
            </div>
          )
        })}
      </div>
      {/* Beside November's bar, each label level with its part. */}
      <div className="flex gap-x-8 max-lg:mt-4 lg:h-96 lg:flex-col lg:justify-end">
        <span
          className="leading-tight text-hm-red lg:flex lg:flex-col lg:justify-center"
          style={{ flexBasis: `${(last.cloud / TOP) * 88}%` }}
        >
          <span className="figure block h4">{k(last.cloud)}</span> Through a cloud
        </span>
        <span
          className="leading-tight lg:flex lg:flex-col lg:justify-center"
          style={{ flexBasis: `${(last.direct / TOP) * 88}%` }}
        >
          <span className="figure block h4">{k(last.direct)}</span> Direct
        </span>
      </div>
    </div>
  )
}

function Bridge() {
  const pct = (v: number) => (v / TOP) * 88
  const starts = BRIDGE.map((_, i) =>
    BRIDGE.slice(0, i).reduce((n, b) => (b.total ? b.usd : n + b.usd), 0),
  )
  return (
    <div
      className="grid grid-cols-4"
      role="img"
      aria-label={`January to November: ${BRIDGE.map((b) => `${b.name} ${usd(b.usd)}`).join(", ")}`}
    >
      {BRIDGE.map((b, i) => {
        const base = b.total ? 0 : starts[i]
        const top = base + b.usd
        return (
          <div key={b.name}>
            <div className="relative h-72 md:h-96">
              <span
                className={cn(
                  "absolute left-0 right-3 md:right-6",
                  b.total ? "bg-hm-ink" : "bg-hm-red",
                )}
                style={{ bottom: `${pct(base)}%`, height: `${pct(b.usd)}%` }}
              />
              {/* The level each bar hands to the next. */}
              {i < BRIDGE.length - 1 && (
                <span
                  className="absolute right-0 h-0.5 w-3 bg-hm-ink md:w-6"
                  style={{ bottom: `calc(${pct(top)}% - 2px)` }}
                />
              )}
              <span
                className="figure absolute left-0 pb-2 text-[1.35rem] md:text-[2.25rem]"
                style={{ bottom: `${pct(top)}%` }}
              >
                {b.total ? k(b.usd) : `+${usd(b.usd)}`}
              </span>
            </div>
            <span className="mt-2 block pr-2 text-sm leading-tight">{b.name}</span>
          </div>
        )
      })}
    </div>
  )
}

/** Two bars a model, both against its direct price. The red end is what the cloud adds. */
function Prices() {
  return (
    <div>
      <p className="text-sm">Price per 1M tokens, input and output</p>
      <ul className="mt-3 border-t border-hm-stone">
        {PRICES.map((p) => {
          const more = p.b[1] / p.a[1] - 1
          return (
            <li
              key={p.model}
              className="grid grid-cols-[1fr_auto] items-center gap-x-8 gap-y-3 row row-tall md:grid-cols-[13rem_1fr_6rem]"
            >
              <h4 className="display h4">{p.model}</h4>
              <p
                className={cn(
                  "figure text-right text-[2.25rem] md:order-3",
                  p.gap === "+10%" && "text-hm-red",
                )}
              >
                {p.gap}
              </p>
              <ul className="space-y-2 max-md:col-span-2">
                {[p.a, p.b].map(([id, i, o], n) => (
                  <li key={id} className="grid grid-cols-[1.75rem_1fr] items-center gap-3">
                    <Logo name={channel(id).logo} className="size-7" title={channel(id).name} />
                    <span className="relative flex h-9 items-center">
                      <span
                        className="absolute inset-y-0 left-0 bg-hm-ink"
                        style={{ width: "88%" }}
                        aria-hidden
                      />
                      {n === 1 && more > 0.001 && (
                        <span
                          className="absolute inset-y-0 bg-hm-red"
                          style={{ left: "88%", width: `${more * 88}%` }}
                          aria-hidden
                        />
                      )}
                      <span className="relative pl-3 tabular-nums text-white">
                        ${i.toFixed(2)} in, ${o.toFixed(2)} out
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Split({ by, rows }: { by: string; rows: [string, number][] }) {
  const max = Math.max(...rows.map((r) => r[1]))
  return (
    <div>
      <h4 className="display h4">{by}</h4>
      <ul className="mt-3 space-y-2.5">
        {rows.map(([name, v], i) => (
          <li key={name}>
            <span className="flex justify-between gap-3 text-sm">
              {name} <span className="font-semibold tabular-nums">{k(v)}</span>
            </span>
            <span
              className={cn("mt-1 block h-2", i === rows.length - 1 ? "bg-hm-stone" : "bg-hm-ink")}
              style={{ width: `${(v / max) * 100}%` }}
              aria-hidden
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Waste() {
  return (
    <div>
      <div
        className="grid grid-cols-[repeat(20,1fr)] gap-1 md:grid-cols-[repeat(25,1fr)] md:gap-1.5"
        role="img"
        aria-label="100 squares, two of them red: $201 of $9,803"
      >
        {Array.from({ length: 100 }, (_, i) => (
          <span key={i} className={cn("aspect-square", i < 2 ? "bg-hm-red" : "bg-hm-stone")} />
        ))}
      </div>
      <ul className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-3">
        {[
          ...WASTE.filter((w) => w.usd > 0),
          { usd: 0, what: "Calls with no team, retired keys, development and test" },
        ].map((w) => (
          <li key={w.what} className="leading-snug">
            <span className={cn("figure mb-1.5 block text-[2.25rem]", w.usd > 0 && "text-hm-red")}>
              ${w.usd}
            </span>
            {w.what}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One real question, asked on 28 December 2026. Each step points at its place in the screenshot:
 *  `from` is where the note sits and `to` where its line lands, both in % of the picture's height. */
const ASK: { t: string; d: string; logos?: LogoName[]; from: number; to: number }[] = [
  { t: "You ask", d: "“What did the care bot cost last month, by model?”", from: 0, to: 14.2 },
  {
    t: "Pi Durable runs the agent",
    d: "It uses an Anthropic or OpenAI model, and saves every step.",
    logos: ["pi", "thesvg:anthropic", "logos:openai-icon"],
    from: 19.1,
    to: 19,
  },
  {
    t: "It finds the right names",
    d: "“Care bot” is stored as care-bot. “Last month” is November.",
    from: 38,
    to: 22.3,
  },
  {
    t: "It writes the SQL",
    d: "Read-only, on a DuckDB copy of the lake's tables.",
    logos: ["logos:duckdb-icon"],
    from: 57,
    to: 31.3,
  },
  {
    t: "It answers, with its source",
    d: "$2,457, linked to the query behind it.",
    from: 76,
    to: 65.3,
  },
]

function Ask() {
  return (
    <>
      <div className="part grid gap-x-8 gap-y-4 lg:grid-cols-12 lg:items-end">
        <h3 className="display h3 lg:col-span-6">Query it in natural language</h3>
        <p className="max-w-2xl text-lg leading-snug lg:col-span-6">
          This is{" "}
          <strong className="font-semibold">agentic retrieval-augmented generation (RAG)</strong>,
          with <strong className="font-semibold">Pi Durable</strong> as the harness. The agent
          decides what to look up, retrieves it, and answers from what it found.
        </p>
      </div>
      <div className="mt-10 grid gap-y-8 lg:grid-cols-[4fr_1fr_7fr]">
        <ol className="relative max-lg:space-y-5">
          {ASK.map((s) => (
            <li
              key={s.t}
              className="lg:absolute lg:inset-x-0 lg:top-(--from)"
              style={{ "--from": `${s.from}%` } as CSSProperties}
            >
              <h4 className="display h4">{s.t}</h4>
              <p className="mt-1.5 max-w-sm leading-snug">{s.d}</p>
              {s.logos && (
                <span className="mt-2.5 flex gap-3">
                  {s.logos.map((n) => (
                    <Logo key={n} name={n} className="size-7" />
                  ))}
                </span>
              )}
            </li>
          ))}
        </ol>
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="hidden h-full w-full lg:block"
          aria-hidden
        >
          {ASK.map((s) => (
            <path
              key={s.t}
              d={`M-20,${s.from + 1.4} H20 L80,${s.to} H100`}
              fill="none"
              stroke="#e50010"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <Shot
          src={ask}
          alt="Dashboard: the agent answers what the care bot cost last month, by model, showing its SQL and source"
          className="outline-1 outline-hm-stone"
          imgClassName="aspect-[1904/3040]"
          tall
        />
      </div>
    </>
  )
}

export function Answers() {
  return (
    <Section
      id="answers"
      title="Leadership's four questions"
      lede="2026 figures: mock history sent through the real pipeline."
    >
      <div>
        <Answer
          q="What are we spending?"
          a="$9.8K in November, up from $6.4K in January"
          below={
            <>
              <p className="text-sm">January to November 2026</p>
              <div className="mt-2 grid gap-x-8 gap-y-8 sm:grid-cols-3">
                {SPLITS.map((x) => (
                  <Split key={x.by} {...x} />
                ))}
              </div>
            </>
          }
        >
          <Spend />
        </Answer>
        <Answer
          q="How much are we using, and is that driving the cost?"
          a="27% more tokens, which is half the rise. Pricier models did the rest"
          side={
            <dl className="mt-8 space-y-5">
              {USAGE.map((u) => (
                <div key={u.name}>
                  <dt>{u.name}</dt>
                  <dd className="figure mt-1 flex items-center gap-3 text-[2.25rem]">
                    {u.from}{" "}
                    <ArrowRight className="size-6 text-hm-red" role="img" aria-label="to" /> {u.to}
                  </dd>
                </div>
              ))}
            </dl>
          }
        >
          <Bridge />
          <p className="note">The same model cost the same in both months.</p>
        </Answer>
        <Answer q="Which channel has the best price?" a="Claude Haiku costs 10% more on Bedrock">
          <Prices />
        </Answer>
        <Answer q="Where is the waste?" a="2% of November spend is worth reviewing">
          <Waste />
        </Answer>
      </div>

      <div className="part flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <h3 className="display h3">The dashboard</h3>
        <a
          href="https://d1gk3n3qrmkuk.cloudfront.net/"
          target="_blank"
          rel="noopener noreferrer"
          className="press inline-flex min-h-13 items-center gap-2 bg-hm-red px-6 py-3 font-semibold text-white hover:bg-hm-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hm-ink"
        >
          Open the live dashboard
          <ArrowUpRight className="size-5" aria-hidden />
        </a>
      </div>
      <Shot
        src={overview}
        alt="Dashboard overview: spend, budget, tokens and attribution"
        className="part-body outline-1 outline-hm-stone"
        imgClassName="aspect-[2000/1200]"
      />
      <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-3">
        {[
          {
            src: breakdown,
            t: "Who spends it",
            alt: "Dashboard: spend by department, team and app",
          },
          {
            src: drivers,
            t: "Why it changed",
            alt: "Dashboard: why spend changed month over month",
          },
          {
            src: trust,
            t: "Does it match the invoice",
            alt: "Dashboard: usage API compared with the bill, day by day",
          },
        ].map((s) => (
          <Shot
            key={s.t}
            src={s.src}
            alt={s.alt}
            title={s.t}
            className="outline-1 outline-hm-stone"
            imgClassName="aspect-[2208/960]"
          />
        ))}
      </div>

      <Ask />
    </Section>
  )
}
