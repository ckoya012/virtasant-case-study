import { ArrowRight, Check, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { Chip, Section } from "@/components/section";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { CHANNELS, SOURCES } from "@/data/content";

export function Sources() {
  return (
    <Section id="sources" index="01 · SOURCES" title="Where every number comes from" lede="Each channel has a bill. Only the direct vendors also have a usage application programming interface (API).">
      <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-3">
        {CHANNELS.map((c) => {
          const s = SOURCES[c.id];
          return (
            <HoverCard key={c.id} openDelay={120}>
              <HoverCardTrigger asChild>
                <article tabIndex={0} className="flex flex-col gap-5 bg-white p-6 outline-none focus-visible:ring-2 focus-visible:ring-hm-red">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Logo name={c.logo} className="size-10" />
                      <div>
                        <h3 className="text-xl font-semibold">{c.name}</h3>
                        <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">{c.via}</p>
                      </div>
                    </div>

                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="flex items-center gap-2 border border-border p-2">
                      <Logo name={s.spendLogo} className="size-5" />
                      <span>
                        <span className="block font-mono text-[10px] uppercase text-muted-foreground">spend</span>
                        {s.spend}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 border border-border p-2">
                      {s.usage ? <Check className="size-5 text-hm-ink" aria-hidden /> : <X className="size-5 text-hm-stone" aria-hidden />}
                      <span>
                        <span className="block font-mono text-[10px] uppercase text-muted-foreground">usage API</span>
                        {s.usage ? "yes" : "no"}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="h-1.5 bg-hm-sand" aria-hidden>
                      <div className="h-full bg-hm-ink" style={{ width: `${(s.sla / 50) * 100}%` }} />
                    </div>
                    <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
                      freshness service-level agreement (SLA): {s.sla} h
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Chip>team ← {s.team}</Chip>
                    <Chip>app ← {s.app}</Chip>
                  </div>
                </article>
              </HoverCardTrigger>
              <HoverCardContent className="w-64 rounded-none border-hm-ink">
                <p className="font-mono text-[10px] uppercase tracking-widest text-hm-red">Can't give you</p>
                <p className="mt-1 text-sm">{s.gap}</p>
              </HoverCardContent>
            </HoverCard>
          );
        })}
      </div>

      <div className="mt-12 grid items-center gap-4 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        <Lane title="Billing APIs" sub="money of record" items={["Costs API", "Cost report", "Cost and Usage Report (CUR) 2.0", "FinOps Open Cost and Usage Specification (FOCUS)", "BigQuery export"]} strong />
        <ArrowRight className="mx-auto size-8 rotate-90 text-hm-red md:rotate-0" aria-hidden />
        <Lane title="cost_line" sub="billed US dollars (USD) + list USD" items={["one row per bill line"]} mono />
        <ArrowRight className="mx-auto size-8 rotate-90 text-hm-red md:rotate-0" aria-hidden />
        <Lane title="reconcile" sub="vs usage_line, ±2%" items={["OpenAI: tokens", "Claude: requests"]} mono />
      </div>
    </Section>
  );
}

function Lane({ title, sub, items, strong, mono }: { title: string; sub: string; items: string[]; strong?: boolean; mono?: boolean }) {
  return (
    <div className={strong ? "bg-hm-ink p-5 text-white" : "border-2 border-hm-ink bg-white p-5"}>
      <p className={mono ? "font-mono text-lg font-semibold" : "text-lg font-semibold"}>{title}</p>
      <p className="text-sm opacity-70">{sub}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {items.map((i) => (
          <span key={i} className={strong ? "border border-white/30 px-2 py-0.5 text-xs" : "border border-border px-2 py-0.5 text-xs"}>
            {i}
          </span>
        ))}
      </div>
    </div>
  );
}
