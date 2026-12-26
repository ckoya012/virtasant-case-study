import { ArrowRight, ReceiptText } from "lucide-react";
import { Logo } from "@/components/logo";
import { CHANNELS } from "@/data/content";
import { Architecture } from "@/sections/architecture";

/** Leadership's questions from the brief, in the order sections/answers.tsx answers them. */
const QUESTIONS = ["What are we spending?", "Is usage driving it up?", "Which channel has the best price?", "Where is the waste?"];

function Next() {
  return (
    <span className="absolute -bottom-7 left-1/2 z-10 grid size-10 -translate-x-1/2 place-items-center rounded-full bg-hm-red text-white lg:-right-7 lg:bottom-auto lg:left-auto lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0" aria-hidden>
      <ArrowRight className="size-5 rotate-90 lg:rotate-0" />
    </span>
  );
}

/** The talk opens here: what is wrong at Helias today. Kept short so the architecture follows quickly. */
export function Problem() {
  return (
    <header id="top" className="pb-20 pt-6 md:pb-24">
      <div className="wrap">
        <h1 className="display text-[2.75rem] md:text-6xl">Helias can't see its AI spend</h1>
        <ol className="mt-8 grid gap-4 lg:grid-cols-[1.25fr_1fr_1.25fr]">
          <li className="relative rounded-3xl bg-hm-sand p-6 md:p-8">
            <h2 className="text-2xl font-semibold tracking-tight">Teams buy AI six ways</h2>
            <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4">
              {CHANNELS.map((c) => (
                <li key={c.id} className="flex items-center gap-3 font-medium">
                  <Logo name={c.logo} className="size-8" /> {c.name}
                </li>
              ))}
            </ul>
            <Next />
          </li>
          <li className="relative rounded-3xl bg-hm-sand p-6 md:p-8">
            <h2 className="text-2xl font-semibold tracking-tight">Finance gets monthly totals</h2>
            <div className="mt-6 flex items-end gap-3" aria-hidden>
              <ReceiptText className="size-14" strokeWidth={1.5} />
              <ReceiptText className="size-24" strokeWidth={1.25} />
              <ReceiptText className="size-16" strokeWidth={1.5} />
            </div>
            <Next />
          </li>
          <li className="rounded-3xl bg-hm-ink p-6 text-white md:p-8">
            <h2 className="text-2xl font-semibold tracking-tight">Nobody can answer leadership</h2>
            <ul className="mt-6 space-y-3.5">
              {QUESTIONS.map((q) => (
                <li key={q} className="text-lg font-medium">
                  {q}
                </li>
              ))}
            </ul>
          </li>
        </ol>
      </div>
    </header>
  );
}

export function Proposal() {
  return (
    <section id="architecture" aria-labelledby="architecture-title" className="pb-24 pt-6 md:pb-32">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-3">
          <h2 id="architecture-title" className="display text-4xl md:text-[3.25rem]">
            Proposed architecture
          </h2>
          <p className="max-w-md text-lg leading-snug">All six cost and usage reports land in AWS and feed one dashboard.</p>
        </div>
        <div className="mt-3">
          <Architecture />
        </div>
      </div>
    </section>
  );
}
