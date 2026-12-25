import { Expand } from "lucide-react";
import attribution from "@/assets/shots/attribution.jpg";
import budgets from "@/assets/shots/budgets.jpg";
import channels from "@/assets/shots/channels.jpg";
import drivers from "@/assets/shots/drivers.jpg";
import overview from "@/assets/shots/overview.jpg";
import trust from "@/assets/shots/trust.jpg";
import { Logo } from "@/components/logo";
import { Section } from "@/components/section";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const SHOTS = [
  { src: overview, t: "Overview", d: "spend, budget, attribution" },
  { src: drivers, t: "Spend drivers", d: "the monthly bridge" },
  { src: channels, t: "Channels & price", d: "$ / 1M by model × channel" },
  { src: budgets, t: "Budgets", d: "forecast vs budget" },
  { src: attribution, t: "Attribution", d: "how each dollar was tied" },
  { src: trust, t: "Trust", d: "reconciliation + Great Expectations (GX) checks" },
];

export function Gallery() {
  return (
    <Section id="dashboard" index="09 · DASHBOARD" title="The answers, on screen" lede="Ten views over gold. Sample data shown; the live mode reads Athena." tone="paper">
      <div className="mb-6 flex items-center gap-4 text-sm">
        <Logo name="logos:nextjs-icon" className="size-6" /> Next.js
        <Logo name="logos:react" className="size-6" /> React 19
        <Logo name="logos:aws-athena" className="size-6" /> Athena
      </div>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {SHOTS.map((s) => (
          <Dialog key={s.t}>
            <DialogTrigger asChild>
              <button type="button" className="group text-left outline-none focus-visible:ring-2 focus-visible:ring-hm-red">
                <div className="relative overflow-hidden border border-border bg-white">
                  <img src={s.src} alt={`Dashboard: ${s.t}`} className="aspect-[16/10] w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
                  <span className="absolute right-2 top-2 grid size-8 place-items-center bg-hm-ink text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Expand className="size-4" aria-hidden />
                  </span>
                </div>
                <p className="mt-3 font-semibold">{s.t}</p>
                <p className="text-sm text-muted-foreground">{s.d}</p>
              </button>
            </DialogTrigger>
            <DialogContent className="max-w-[min(1440px,95vw)] rounded-none p-2 sm:max-w-[min(1440px,95vw)]">
              <DialogTitle className="sr-only">{s.t}</DialogTitle>
              <img src={s.src} alt={`Dashboard: ${s.t}`} className="w-full" />
            </DialogContent>
          </Dialog>
        ))}
      </div>
    </Section>
  );
}
