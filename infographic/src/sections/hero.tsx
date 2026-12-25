import { Scale, Search, TrendingUp, Wallet } from "lucide-react";
import { Logo } from "@/components/logo";
import { APPS, CHANNELS, TEAMS } from "@/data/content";

const QUESTIONS = [
  { icon: Wallet, q: "What do we spend?", a: "by team, app, model", href: "#model" },
  { icon: TrendingUp, q: "Why did it move?", a: "volume · mix · price", href: "#drivers" },
  { icon: Scale, q: "Which channel is cheapest?", a: "$ / 1M tokens, same model", href: "#same-model" },
  { icon: Search, q: "Where is the waste?", a: "no owner · retired keys", href: "#attribution" },
];

export function Hero() {
  const stats = [
    ["6", "channels"],
    [String(TEAMS.length), "teams"],
    [String(APPS.length), "apps"],
    ["4", "lake layers"],
    ["29", "Great Expectations (GX) checks"],
    ["5 min", "refresh"],
  ];
  return (
    <header id="top" className="border-b border-border bg-white">
      <div className="mx-auto grid max-w-[1280px] gap-12 px-6 pb-16 pt-20 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <p className="font-mono text-xs font-semibold tracking-[0.2em] text-hm-red">VIRTASANT CASE STUDY · HELIAS</p>
          <h1 className="mt-4 text-6xl font-bold leading-[0.95] tracking-tight md:text-8xl">
            AI spend.
            <br />
            One view<span className="text-hm-red">.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg text-muted-foreground">
            Every provider's own bill for artificial intelligence (AI), conformed into one model, checked on every refresh. Built and running.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {CHANNELS.map((c) => (
              <span key={c.id} className="flex items-center gap-2 border border-border bg-white px-3 py-2 text-sm font-medium">
                <Logo name={c.logo} className="size-5" />
                {c.name}
              </span>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px self-end bg-border">
          {QUESTIONS.map(({ icon: Icon, q, a, href }) => (
            <a
              key={q}
              href={href}
              className="group flex min-h-40 flex-col justify-between bg-white p-5 transition-colors hover:bg-hm-red hover:text-white focus-visible:bg-hm-red focus-visible:text-white focus-visible:outline-none"
            >
              <Icon className="size-7 text-hm-red group-hover:text-white group-focus-visible:text-white" aria-hidden />
              <span>
                <span className="block text-lg font-semibold leading-tight">{q}</span>
                <span className="mt-1 block font-mono text-xs opacity-70">{a}</span>
              </span>
            </a>
          ))}
        </div>
      </div>
      <div className="border-t border-border bg-hm-ink text-white">
        <dl className="mx-auto grid max-w-[1280px] grid-cols-3 px-6 md:grid-cols-6">
          {stats.map(([v, l]) => (
            <div key={l} className="border-white/10 py-5 md:border-l md:pl-5 md:first:border-l-0 md:first:pl-0">
              <dt className="sr-only">{l}</dt>
              <dd className="text-3xl font-bold tabular-nums">{v}</dd>
              <dd className="font-mono text-[11px] uppercase tracking-widest text-white/60">{l}</dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  );
}
