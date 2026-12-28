import { Logo, type LogoName } from "@/components/logo"
import { Rows, Section, Side } from "@/components/section"
import { DECISIONS, SKIPPED } from "@/data/content"
import { cn } from "@/lib/utils"

const HARD = [
  ["Bills change late", "Re-read the last 7 days, or replace the whole month"],
  ["Tags only count once switched on", "Also match by key and account"],
  [
    "Units differ: cents, Canadian dollars, per 1K or 1M",
    "Convert everything to US dollars and tokens",
  ],
  ["Average prices mislead", "Compare input and output separately"],
  ["Shared gateways hide the caller", "Pass the app name with each request"],
  ["Keys rotate", "Keep a record of every key issued"],
]

/* Collector logs, 24 Dec 2026: 20:54 to 23:20 UTC, until lock.py shipped. */
const BROKE = [
  [
    "Two runs overlapped, and the next 91 loads failed",
    "Each run takes a lock first. It has not happened since.",
  ],
  [
    "Azure raised a day's cost after I had loaded it",
    "Every Azure file replaces the whole month, so the new cost came through.",
  ],
  [
    "OpenAI billed $0.00 for most of my test calls",
    "I keep the zero, with the list price beside it.",
  ],
]

/* bronze.aws_cur rows for 2026-12 and refresh-medallion's peak memory, read 28 Dec 2026. */
const GROWTH = [
  [
    "Loading the AWS bill",
    "34,000 lines in December, all read into memory",
    "Ask AWS for only the Bedrock lines",
  ],
  [
    "Refreshing silver and gold",
    "Up to 0.9 of 2 GB of memory",
    "Rebuild fewer months at a time, then let Athena or Spark write the tables",
  ],
  [
    "Serving the dashboard",
    "One container",
    "Move the chat history to a shared database, then add containers",
  ],
]

const NEW = [
  [
    "A provider",
    "Source entry, collector, one SQL file, team containers, its name in the checks",
    "Ownership, US dollars, gold tables, alarms, dashboard. A new cloud also needs its name in four gold queries.",
  ],
  [
    "A model",
    "One line in the model list",
    "Spend counts from day one, flagged as unknown until listed",
  ],
]

const ASSUMED = [
  ["Daily figures are enough", "A gateway could stream live estimates. The bill still decides."],
  [
    "Every key comes from the registry",
    "Spend on a personal card stays hidden. That needs a purchasing rule.",
  ],
  ["ChatGPT seats are out of scope", "Load them as a monthly cost per team."],
  [
    "Nobody uses Claude on Vertex AI yet",
    "First check how Google names it on the bill. My filter could miss it.",
  ],
  [
    "Helias pays for what it uses",
    "Reserved capacity costs the same when idle. Spread it over the time it covers.",
  ],
  ["No outage lasts over 7 days", "Reload the missing days by hand."],
]

export function Watch() {
  return (
    <section id="watch" aria-labelledby="watch-title" className="section">
      <div className="wrap">
        <Side first id="watch-title" title="What could go wrong">
          <Rows head={["Risk", "Response"]} rows={HARD} />
        </Side>
        <Side title="What went wrong while building it">
          <Rows head={["What happened", "What I do now"]} rows={BROKE} />
        </Side>
        <Side
          title="What breaks first as it grows"
          note="More AI calls add few rows, because bills are hourly or daily totals. More apps, models and providers add most of them."
        >
          <Rows head={["Part", "Today", "When it gets too big"]} rows={GROWTH} />
        </Side>
        <Side title="Adding a provider or model">
          <Rows head={["New", "What I add", "What already works"]} rows={NEW} />
        </Side>
        <Side title="What I assumed">
          <Rows head={["I assume", "If that's wrong"]} rows={ASSUMED} />
        </Side>
      </div>
    </section>
  )
}

/** `inline`: on a phone the text runs on from its label, so the logo steps aside. */
function WithLogo({ name, text, inline }: { name?: LogoName; text: string; inline?: boolean }) {
  return (
    <span className={cn("flex items-baseline gap-3", inline && "max-md:inline")}>
      {name && (
        <Logo name={name} className={cn("-mt-0.5 size-7 self-start", inline && "max-md:hidden")} />
      )}{" "}
      <span>{text}</span>
    </span>
  )
}

/** A logo that says what it is on hover, keyboard focus or tap. `[:hover]`, because Tailwind's own hover variant is off on touch screens. */
function LogoTip({ name, tip }: { name: LogoName; tip: string }) {
  return (
    <button
      type="button"
      aria-label={tip}
      onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
      className="group relative -mt-0.5 shrink-0 cursor-help self-start"
    >
      <Logo name={name} className="size-7" />
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-0 z-10 mb-2 w-max max-w-[17rem] bg-hm-ink px-3 py-1.5 text-left text-sm font-semibold leading-snug tracking-normal text-white group-focus-visible:visible group-[:hover]:visible"
      >
        {tip}
      </span>
    </button>
  )
}

export function Decisions() {
  return (
    <Section id="decisions" title="Design decisions">
      <Rows
        big
        head={["Chose", "Instead of", "Why"]}
        rows={DECISIONS.flatMap((d) =>
          d.over.map((o, i) => [
            i ? null : <WithLogo key="pick" name={d.logo} text={d.pick} />,
            <WithLogo key="pass" inline name={o.logo} text={o.pass} />,
            o.why,
          ]),
        )}
      />
      <Side title="Common practice I left out">
        <Rows
          head={["Usual practice", "What I do", "Why"]}
          rows={SKIPPED.map((s) => [
            <span key="usual" className="flex items-baseline gap-3">
              {s.logos?.map((l) => (
                <LogoTip key={l.name} {...l} />
              ))}{" "}
              <span>{s.usual}</span>
            </span>,
            s.here,
            s.why,
          ])}
        />
      </Side>
    </Section>
  )
}
