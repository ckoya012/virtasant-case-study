import { useState } from "react"
import { ChannelLogo, Logo, type LogoName } from "@/components/logo"
import { Hint, Section, Side } from "@/components/section"
import { CHANNELS, type ChannelId, channel, EDGES, SPELLINGS, TABLES } from "@/data/content"
import { BILL_LINES } from "@/data/lake"
import { cn } from "@/lib/utils"

const GRAIN: [string, string][] = [
  ["Day", "24 Dec"],
  ["Channel", "Azure"],
  ["Team", "Trend Studio"],
  ["App", "sketch-gen"],
  ["Model", "gpt-4.1-mini"],
  ["Token type", "Input"],
  ["Matched by", "Tag"],
  ["Charged", "$0.0000767"],
]

const BILL: Record<ChannelId, string> = {
  openai: "OpenAI's",
  anthropic: "Anthropic's",
  gemini: "Google AI Studio's",
  vertex: "Vertex AI's",
  "azure-openai": "Azure's",
  bedrock: "AWS's",
}
const steps = (
  id: ChannelId,
): { logo: LogoName; title: string; value: string; lines: [string, string]; fill: string }[] => {
  const { bill, silver, gold } = BILL_LINES[id]
  const c = channel(id)
  return [
    {
      logo: c.cloud ?? c.logo,
      title: `${BILL[id]} cost report says`,
      value: bill.value,
      lines: [`“${bill.name}”`, bill.amount],
      fill: "bg-[#ead9cb]",
    },
    {
      logo: "logos:aws-s3",
      title: "Silver translates",
      value: silver.value,
      lines: [silver.why, silver.owner],
      fill: "bg-[#e4e4e4]",
    },
    {
      logo: "logos:aws-athena",
      title: "Gold counts",
      value: gold.value,
      lines: [gold.what, gold.lines],
      fill: "bg-[#f1e2b4]",
    },
  ]
}

/** A panel's own colour, cut to a point that reaches into the next panel. */
function Point({ fill }: { fill: string }) {
  return (
    <span
      className={cn(
        "absolute left-0 top-full z-10 h-5 w-full [clip-path:polygon(0_0,100%_0,50%_100%)] lg:left-full lg:top-0 lg:h-full lg:w-9 lg:[clip-path:polygon(0_0,100%_50%,0_100%)]",
        fill,
      )}
      aria-hidden
    />
  )
}

function Journey() {
  const [sel, setSel] = useState<ChannelId>("azure-openai")
  const all = CHANNELS.map((c) => ({ id: c.id, steps: steps(c.id) }))
  return (
    <div>
      <Hint>Click a provider to see a line from its cost report.</Hint>
      <div
        role="group"
        aria-label="Provider"
        className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-6 lg:gap-x-0"
      >
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={sel === c.id}
            onClick={() => setSel(c.id)}
            className={cn(
              "flex min-h-16 items-center gap-3.5 border-b-4 text-left font-semibold leading-tight",
              sel === c.id ? "border-hm-red" : "border-hm-stone hover:border-hm-ink",
            )}
          >
            <ChannelLogo logo={c.logo} cloud={c.cloud} className="size-8" />
            {c.name}
          </button>
        ))}
      </div>
      <ol className="mt-6 grid lg:grid-cols-3" aria-live="polite">
        {[0, 1, 2].map((i) => (
          <li key={i} className={cn("relative grid min-w-0 grid-cols-1", all[0].steps[i].fill)}>
            {/* All six sit in the same cell, so the tallest one sets the height and nothing moves. */}
            {all.map(({ id, steps: s }) => (
              <div
                key={id}
                className={cn(
                  "px-6 pb-7 pt-6 [grid-area:1/1] md:py-8",
                  i ? "pt-9 lg:pl-16" : "md:pl-8",
                  id !== sel && "invisible",
                )}
              >
                <h3 className="flex items-center gap-3 text-lg font-semibold">
                  <Logo name={s[i].logo} className="size-7" /> {s[i].title}
                </h3>
                <p className="figure mt-6 whitespace-nowrap text-[2.75rem] md:text-[3.75rem] lg:text-[2.75rem] xl:text-[3.75rem]">
                  {s[i].value}
                </p>
                <p className="mt-5 leading-snug [overflow-wrap:anywhere]">{s[i].lines[0]}</p>
                <p className="mt-1 leading-snug">{s[i].lines[1]}</p>
              </div>
            ))}
            {i < 2 && <Point fill={all[0].steps[i].fill} />}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** The two spellings meet at one name. */
function Meet() {
  return (
    <svg
      viewBox="0 0 80 100"
      preserveAspectRatio="none"
      className="hidden h-full min-h-20 w-full md:block"
      aria-hidden
    >
      {[25, 75].map((y) => (
        <path
          key={y}
          d={`M0,${y} C44,${y} 36,50 80,50`}
          fill="none"
          stroke="#e50010"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

const W = 1400
const COL = { dim: 0, fact: 520, gold: 990 } as const
const BW = { dim: 370, fact: 330, gold: 410 } as const
const BH = 78
/** The two fact tables show their columns, grouped as who, what, how much. */
const COLUMNS: Record<string, string[]> = {
  cost_line: [
    "usage_date, invoice_month",
    "team_env, app_id, scope_id, key_id",
    "model, token_type, tokens",
    "cost, currency, units_per_usd",
    "cost_usd, list_cost_usd",
    "attribution, bronze_row_key",
  ],
  usage_line: [
    "usage_date",
    "team_env, app_id, scope_id, key_id",
    "model, input and output tokens",
    "requests, attribution",
  ],
}
const heightOf = (id: string) => (COLUMNS[id] ? 86 + COLUMNS[id].length * 23 : BH)
const pos = (() => {
  const out: Record<string, { x: number; y: number; w: number }> = {}
  const n = { dim: 0, fact: 0, gold: 0 }
  for (const t of TABLES) {
    const i = n[t.tier]++
    out[t.id] = { x: COL[t.tier], y: t.tier === "fact" ? 60 + i * 280 : 46 + i * 92, w: BW[t.tier] }
  }
  return out
})()

function Schema() {
  const [sel, setSel] = useState<string | null>(null)
  const near = new Set(sel ? EDGES.filter((e) => e.includes(sel)).flat() : [])
  return (
    <div>
      <Hint swipe>Click a table to see what it joins.</Hint>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Schema diagram">
        <svg viewBox={`0 0 ${W} 600`} className="block w-full min-w-[1080px] font-sans">
          {(
            [
              [COL.dim, "Who, what and at what rate"],
              [COL.fact, "What happened"],
              [COL.gold, "What leaders ask"],
            ] as const
          ).map(([x, t]) => (
            <text key={t} x={x} y={24} fontSize={27} className="svg-title" fill="#222222">
              {t}
            </text>
          ))}
          {EDGES.map(([a, b]) => {
            const s = pos[a]
            const e = pos[b]
            const x1 = s.x + s.w
            const y1 = s.y + heightOf(a) / 2
            const y2 = e.y + heightOf(b) / 2
            const mx = (x1 + e.x) / 2
            const on = sel === a || sel === b
            return (
              <path
                key={a + b}
                d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${e.x},${y2}`}
                fill="none"
                stroke={on ? "#e50010" : "#a79d92"}
                strokeWidth={on ? 3 : 1.5}
                className={cn("fade", sel && !on && "opacity-20")}
              />
            )
          })}
          {TABLES.map((t) => {
            const p = pos[t.id]
            const hero = t.id === "spend_daily"
            const dark = t.tier === "fact"
            const ink = dark || hero ? "#fff" : "#222222"
            return (
              <g
                key={t.id}
                role="button"
                tabIndex={0}
                aria-pressed={sel === t.id}
                aria-label={`${t.id}: one row is ${t.row}. Key: ${t.key}`}
                onClick={() => setSel(sel === t.id ? null : t.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSel(sel === t.id ? null : t.id)
                  }
                }}
                className={cn(
                  "fade cursor-pointer",
                  sel && sel !== t.id && !near.has(t.id) && "opacity-25",
                )}
              >
                <rect
                  x={p.x}
                  y={p.y}
                  width={p.w}
                  height={heightOf(t.id)}
                  fill={hero ? "#e50010" : dark ? "#222222" : "#f4f1ec"}
                />
                <text
                  x={p.x + 18}
                  y={p.y + (t.tier === "gold" ? 34 : 24)}
                  fontSize={18}
                  fontWeight={600}
                  fill={ink}
                >
                  {t.id}
                </text>
                <text x={p.x + 18} y={p.y + (t.tier === "gold" ? 56 : 45)} fontSize={14} fill={ink}>
                  {t.row}
                </text>
                {t.tier !== "gold" && (
                  <text x={p.x + 18} y={p.y + 65} fontSize={14} fill={ink} opacity={0.85}>
                    Key: {t.key}
                  </text>
                )}
                {COLUMNS[t.id]?.map((c, i) => (
                  <text key={c} x={p.x + 18} y={p.y + 97 + i * 23} fontSize={14} fill={ink}>
                    {c}
                  </text>
                ))}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

export function DataModel() {
  return (
    <Section
      id="model"
      title="How a cost line becomes a row"
      lede="One line from each cost report. OpenAI's is mock, the rest are real lines from 24 December 2026."
    >
      <Journey />

      <div className="part grid gap-x-8 gap-y-4 lg:grid-cols-12 lg:items-end">
        <h3 className="display h3 lg:col-span-8">How the tables connect</h3>
        <p className="max-w-md leading-snug lg:col-span-4">
          Teams, apps and accounts carry dates, so a reorg does not change past months.
        </p>
      </div>
      <div className="mt-6">
        <Schema />
      </div>
      <p className="note">
        These six gold tables are keyed by grain_key. Four more watch the pipeline: month_close,
        restatements, dq_results and pipeline_health.
      </p>

      <Side
        title="Same model, different names"
        note="dim_model gives each model one name, so I can compare its price across channels."
      >
        <ul className="border-t-2 border-hm-ink">
          {SPELLINGS.map((s) => (
            <li
              key={s.model}
              className="grid items-center gap-x-6 gap-y-3 row row-tall md:grid-cols-[1.35fr_5rem_1fr]"
            >
              <ul className="space-y-3">
                {s.bills.map(([id, name]) => {
                  const c = channel(id)
                  return (
                    <li key={id} className="flex min-h-12 items-center gap-5 leading-snug">
                      <ChannelLogo
                        logo={c.logo}
                        cloud={c.cloud}
                        className="size-8"
                        title={c.name}
                      />
                      <span className="[overflow-wrap:anywhere]">{name}</span>
                    </li>
                  )
                })}
              </ul>
              <Meet />
              <p className="display text-[2.25rem] md:text-[2.25rem]">{s.model}</p>
            </li>
          ))}
        </ul>
      </Side>

      <h3 className="display h3 part">One row of spend_daily</h3>
      <dl className="part-body grid grid-cols-2 gap-x-6 border-y-2 border-hm-ink sm:grid-cols-4 xl:grid-cols-8">
        {GRAIN.map(([label, v]) => (
          <div key={label} className="py-3.5">
            <dt className="text-sm">{label}</dt>
            <dd className="display mt-2 h4">{v}</dd>
          </div>
        ))}
      </dl>
      <h4 className="mt-12 text-lg font-semibold">Why one row per day</h4>
      {/* Coarse to fine, left to right, on one line. */}
      <ol className="mt-4 grid gap-y-6 sm:grid-cols-4">
        {[
          ["Month", "Hides the day a cost jumped"],
          ["Day", "The finest detail all six cost reports share"],
          ["Hour", "OpenAI and Azure report cost by day"],
          ["Request", "No provider reports cost per request"],
        ].map(([t, d]) => (
          <li key={t} className="relative border-t-2 border-hm-ink pr-6 pt-5">
            <span
              className={cn(
                "absolute left-0 top-[-1px] -translate-y-1/2",
                t === "Day" ? "size-5 bg-hm-red" : "h-4 w-0.5 bg-hm-ink",
              )}
              aria-hidden
            />
            <span className={cn("display block h4", t === "Day" && "text-hm-red")}>{t}</span>
            <span className="mt-1 block leading-snug">{d}</span>
          </li>
        ))}
      </ol>
    </Section>
  )
}
