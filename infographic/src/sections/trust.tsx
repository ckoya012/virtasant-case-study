import { Equal } from "lucide-react";
import { Logo } from "@/components/logo";
import { Section } from "@/components/section";
import { CHECKS } from "@/data/content";
import { RECONCILED } from "@/data/lake";

const n = (v: number) => v.toLocaleString("en-US");

export function Trust() {
  return (
    <Section id="trust" title="How the numbers are checked" lede="If usage and the bill disagree, the bill stands and the gap is flagged." tone="ink">
      <div className="grid gap-5 lg:grid-cols-2">
        <article className="flex min-w-0 flex-col rounded-3xl bg-white p-6 text-hm-ink md:p-9">
          <h3 className="text-2xl font-semibold tracking-tight">Usage against the bill, daily</h3>
          <div className="my-8 grid flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center md:gap-4 [&>*]:self-center">
            {["Usage API", "Bill"].map((s, i) => (
              <div key={s} className={`rounded-2xl px-2 py-8 ${i ? "order-3 bg-hm-ink text-white" : "bg-hm-sand"}`}>
                <span className="flex justify-center gap-1.5 md:gap-3">
                  {(["logos:openai-icon", "logos:claude-icon"] as const).map((l) => (
                    <span key={l} className="grid size-10 place-items-center rounded-full bg-white">
                      <Logo name={l} className="size-6" />
                    </span>
                  ))}
                </span>
                <span className="mt-3 block text-lg font-semibold">{s}</span>
              </div>
            ))}
            <div className="order-2">
              <Equal className="mx-auto size-10 text-hm-red" strokeWidth={3} aria-hidden />
              <span className="font-semibold">within 2%</span>
            </div>
          </div>
          <p className="mt-auto text-4xl font-semibold tracking-tight md:text-5xl">
            {n(RECONCILED.match)} of {n(RECONCILED.settled)} agree
          </p>
          <p className="mt-2">The other {RECONCILED.settled - RECONCILED.match} are errors I planted in the mock history.</p>
        </article>

        <article className="flex min-w-0 flex-col rounded-3xl bg-white p-6 text-hm-ink md:p-9">
          <h3 className="text-2xl font-semibold tracking-tight">29 checks after every refresh</h3>
          <ul className="mt-8 space-y-4">
            {CHECKS.map((c) => (
              <li key={c.name} className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-5 gap-y-1.5 sm:grid-cols-[250px_1fr]">
                <span className="flex flex-wrap gap-1" aria-hidden>
                  {Array.from({ length: c.n }, (_, i) => (
                    <span key={i} className="size-3 rounded-full bg-hm-ink" />
                  ))}
                </span>
                <span className="font-medium">
                  <span className="sr-only">{c.n}: </span>
                  {c.name}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-auto pt-8">Run with Great Expectations. A failure raises an alarm but does not hold back the dashboard yet.</p>
        </article>
      </div>

      <h3 className="mt-20 text-2xl font-semibold tracking-tight md:text-3xl">How a month closes</h3>
      <ol className="mt-8 grid gap-8 md:grid-cols-3">
        {[
          ["Month ends", "Bills are still settling"],
          ["Day 10", "The month is frozen"],
          ["Later corrections", "Logged beside the frozen number, with an alarm"],
        ].map(([t, d]) => (
          <li key={t}>
            <span className="block text-xl font-semibold">{t}</span>
            {d}
          </li>
        ))}
      </ol>
    </Section>
  );
}
