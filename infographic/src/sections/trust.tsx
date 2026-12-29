import { Logo } from "@/components/logo"
import { Section } from "@/components/section"
import { CHECKS } from "@/data/content"
import { RECONCILED } from "@/data/lake"

const n = (v: number) => v.toLocaleString("en-US")

function Pair({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-3">
      <Logo name="logos:openai-icon" className="size-7 [&_*]:fill-white" />
      <Logo name="thesvg:anthropic" className="size-7 [&_*]:fill-white" />
      {name}
    </span>
  )
}

export function Trust() {
  return (
    <Section
      id="trust"
      title="How the numbers are checked"
      lede="If the usage and cost reports disagree, the cost report stands and the gap is flagged."
      tone="ink"
    >
      <div className="grid gap-x-8 gap-y-16 lg:grid-cols-12">
        <article className="min-w-0 lg:col-span-7">
          <h3 className="text-lg font-semibold">Usage report against cost report, daily</h3>
          <p className="figure mt-5 text-[clamp(7rem,20vw,21rem)] leading-[0.8]! -ml-[0.03em] whitespace-nowrap">
            {n(RECONCILED.match)}
          </p>
          <p className="display mt-[2.2vw] text-[2.25rem] md:text-[3.5rem]">
            of {n(RECONCILED.settled)} agree
          </p>
          <p className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3 text-lg font-semibold">
            <Pair name="Usage report" />
            <span className="figure text-[2.25rem]" aria-label="equals">
              =
            </span>
            <Pair name="Cost report" />
            <span className="font-normal">within 2%</span>
          </p>
          <p className="mt-3">
            The other {RECONCILED.settled - RECONCILED.match} are errors I planted in the mock
            history.
          </p>
        </article>

        <article className="min-w-0 lg:col-span-5">
          <h3 className="text-lg font-semibold">29 checks after every refresh</h3>
          <ul className="mt-5">
            {CHECKS.map((c) => (
              <li
                key={c.name}
                className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-baseline gap-x-3 py-2"
              >
                <span className="figure h4">{c.n}</span>
                <span>
                  {c.name}
                  {/* One square for each check. */}
                  <span className="mt-1.5 flex gap-1" aria-hidden>
                    {Array.from({ length: c.n }, (_, i) => (
                      <span key={i} className="h-2.5 w-4 bg-white" />
                    ))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 max-w-md leading-snug">
            Run with Great Expectations. A failure raises an alarm but does not hold back the
            dashboard yet.
          </p>
        </article>
      </div>

      <h3 className="display h3 part">How a month closes</h3>
      {/* Ten days of settling, then frozen. The red mark is a correction that arrives after that. */}
      <ol className="part-body grid gap-y-8 md:grid-cols-3">
        {[
          ["Month ends", "Costs are still settling"],
          ["Day 10", "The month is frozen"],
          ["Later corrections", "Logged beside the frozen number, with an alarm"],
        ].map(([t, d], i) => (
          <li key={t}>
            <span className="relative flex h-10 gap-1" aria-hidden>
              {i === 0 ? (
                Array.from({ length: 10 }, (_, day) => (
                  <span key={day} className="grow bg-hm-grey last:md:mr-1" />
                ))
              ) : (
                <span className="grow bg-white" />
              )}
              {i === 2 && <span className="absolute -bottom-2 -top-2 left-0 w-2.5 bg-hm-red" />}
            </span>
            <span className="display mt-5 block h4">{t}</span>
            <span className="mt-1 block pr-6 leading-snug">{d}</span>
          </li>
        ))}
      </ol>
    </Section>
  )
}
