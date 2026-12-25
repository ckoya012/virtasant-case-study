import { ArrowRight, CalendarCheck, FileClock, History } from "lucide-react";
import { Logo } from "@/components/logo";
import { Section } from "@/components/section";
import { CHANNELS, GX_FRAMES, SOURCES } from "@/data/content";

const STATUSES = [
  { s: "match", c: "bg-white text-hm-ink" },
  { s: "mismatch", c: "bg-hm-red text-white" },
  { s: "one-sided", c: "border border-hm-red text-hm-red" },
  { s: "provisional", c: "bg-hm-sand text-hm-grey" },
];

export function Trust() {
  const total = GX_FRAMES.reduce((n, f) => n + f.count, 0);
  return (
    <Section id="trust" index="07 · TRUST" title="Checked before anyone reads it" lede="Great Expectations validates every refresh. Billing stays the record; usage cross-checks." tone="ink">
      <div className="grid gap-10 lg:grid-cols-[0.9fr_2fr]">
        <div className="flex flex-col justify-between border border-white/15 p-6">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center bg-hm-red font-mono text-lg font-bold">GX</span>
            <span className="text-lg font-semibold leading-tight">Great Expectations (GX) 1.25</span>
          </div>
          <p className="mt-8 text-8xl font-bold tabular-nums">{total}</p>
          <p className="font-mono text-xs uppercase tracking-widest text-white/60">expectations · 10 checks · 8 frames</p>
          <p className="mt-6 text-sm text-white/70">All passing in production. A failure fails the refresh and alarms.</p>
        </div>
        <div className="grid gap-px bg-white/15 sm:grid-cols-2 xl:grid-cols-4">
          {GX_FRAMES.map((f) => (
            <div key={f.frame} className="flex flex-col bg-hm-ink p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-widest text-white/50">{f.kind}</span>
                <span className={`font-mono text-[10px] uppercase ${f.warn ? "text-hm-red" : "text-white/50"}`}>{f.warn ? "warn" : "fail"}</span>
              </div>
              <p className="mt-2 font-mono text-sm font-semibold">{f.frame}</p>
              <div className="mt-3 flex flex-wrap gap-1" aria-label={`${f.count} expectations`}>
                {Array.from({ length: f.count }, (_, i) => (
                  <span key={i} className={`size-2.5 ${f.warn ? "bg-hm-red" : "bg-white"}`} />
                ))}
              </div>
              <ul className="mt-auto space-y-0.5 pt-4">
                {f.checks.map((c) => (
                  <li key={c} className="truncate font-mono text-[10.5px] text-white/60">
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <h3 className="mt-16 text-2xl font-bold">When two sources disagree</h3>
      <div className="mt-6 grid items-center gap-4 md:grid-cols-[1fr_auto_1fr_auto_2fr]">
        <div className="flex flex-col gap-2">
          {[
            ["Usage application programming interface (API)", "tokens · requests"],
            ["Billing API", "money of record"],
          ].map(([h, d]) => (
            <div key={h} className="flex items-center gap-3 border border-white/20 p-3">
              <Logo name="logos:openai-icon" className="size-6 rounded-full bg-white p-0.5" />
              <Logo name="logos:claude-icon" className="size-6 rounded-full bg-white p-0.5" />
              <span>
                <span className="block font-semibold">{h}</span>
                <span className="text-xs text-white/60">{d}</span>
              </span>
            </div>
          ))}
        </div>
        <ArrowRight className="mx-auto size-8 text-hm-red" aria-hidden />
        <div className="border-2 border-hm-red p-5 text-center">
          <p className="font-mono text-3xl font-bold">±2%</p>
          <p className="text-xs text-white/60">per day × team env × model</p>
        </div>
        <ArrowRight className="mx-auto size-8 text-hm-red" aria-hidden />
        <div className="flex flex-wrap gap-2">
          {STATUSES.map(({ s, c }) => (
            <span key={s} className={`px-3 py-2 font-mono text-sm ${c}`}>
              {s}
            </span>
          ))}
          <p className="w-full text-sm text-white/60">Billing is never replaced by usage.</p>
        </div>
      </div>

      <div className="mt-16 grid gap-10 lg:grid-cols-2">
        <div>
          <h3 className="text-2xl font-bold">Freshness service-level agreement (SLA)</h3>
          <div className="mt-5 space-y-3">
            {CHANNELS.map((c) => (
              <div key={c.id} className="grid grid-cols-[130px_1fr_48px] items-center gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <span className="grid size-6 place-items-center rounded-full bg-white">
                    <Logo name={c.logo} className="size-4" />
                  </span>
                  {c.name}
                </span>
                <div className="h-3 bg-white/10">
                  <div className="h-full bg-white" style={{ width: `${(SOURCES[c.id].sla / 100) * 100}%` }} />
                </div>
                <span className="text-right font-mono text-xs">{SOURCES[c.id].sla} h</span>
              </div>
            ))}
            <div className="grid grid-cols-[130px_1fr_48px] items-center gap-3 text-sm">
              <span>Foreign exchange (FX) rates</span>
              <div className="h-3 bg-white/10">
                <div className="h-full bg-hm-red" style={{ width: "100%" }} />
              </div>
              <span className="text-right font-mono text-xs">100 h</span>
            </div>
          </div>
        </div>
        <div>
          <h3 className="text-2xl font-bold">Month close</h3>
          <ol className="mt-5 grid grid-cols-3 gap-px bg-white/15">
            {[
              { icon: FileClock, t: "Month ends", d: "provisional" },
              { icon: CalendarCheck, t: "Day 10", d: "closed, frozen" },
              { icon: History, t: "Later change", d: "restatement logged + alarm" },
            ].map(({ icon: Icon, t, d }) => (
              <li key={t} className="bg-hm-ink p-4">
                <Icon className="size-7 text-hm-red" aria-hidden />
                <p className="mt-3 font-semibold">{t}</p>
                <p className="text-xs text-white/60">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}
