import { Logo, type LogoName } from "@/components/logo"
import { Rows, Section, Side } from "@/components/section"
import { DECISIONS, SKIPPED } from "@/data/content"
import { cn } from "@/lib/utils"

const HARD = [
  ["Cost reports change late", "Re-read the last 7 days, or replace the whole month"],
  [
    "AWS tags only reach the cost report once switched on",
    "Also match by the app's Bedrock profile and account",
  ],
  [
    "Units differ: cents, Canadian dollars, per 1K or 1M",
    "Convert everything to US dollars and tokens",
  ],
  ["Average prices mislead", "Compare input and output separately"],
  ["Shared gateways hide the caller", "Pass the app name with each request"],
  ["Keys rotate", "Keep a record of every key issued"],
  ["Apps change team or cost center", "Date each change, so past spend stays with the old owner"],
]

/* bronze.aws_cur rows for 2026-12, refresh-medallion's peak memory (0.9 of 2 GB) and the container's average CPU (0.3%), read 28 Dec 2026. */
const GROWTH = [
  [
    "Loading the AWS cost report",
    "34,000 lines in December, loaded by one Lambda",
    "Load only the Bedrock lines",
  ],
  [
    "Refreshing silver and gold",
    "Uses less than half of its 2 GB of memory",
    "Split the work by month, then let Athena or Spark write the tables",
  ],
  [
    "Serving the dashboard",
    "One container, under 1% of its CPU on average",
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
  [
    "Daily figures are enough",
    "A gateway could stream live estimates. The cost report still decides.",
  ],
  [
    "Every app id and cost center is correct",
    "Spend lands on the wrong team, or has no app. IT should enforce both in application service management, before an app gets a key.",
  ],
  [
    "App ids never change",
    "A new id counts as a new app. Link the two to keep its history together.",
  ],
]

export function Watch() {
  return (
    <section id="watch" aria-labelledby="watch-title" className="section">
      <div className="wrap">
        <Side first id="watch-title" title="What could go wrong">
          <Rows head={["Risk", "Response"]} rows={HARD} />
        </Side>
        <Side
          title="How it scales"
          note="More AI calls add very few rows, because cost reports arrive as hourly or daily totals. New apps, models and providers add most of them."
        >
          <Rows head={["Part", "Today", "Next step to scale"]} rows={GROWTH} />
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
