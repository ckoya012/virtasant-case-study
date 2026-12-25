import { BadgePercent, Clock4, Coins, FileWarning, KeyRound, Ruler, Split, Tags } from "lucide-react";
import { Section } from "@/components/section";

const ITEMS = [
  { icon: Clock4, h: "Lag: minutes to a day", d: "Today is always provisional." },
  { icon: Tags, h: "Tags aren't retroactive", d: "Never rely on tags alone." },
  { icon: Ruler, h: "Units differ", d: "Cents, Canadian dollars (CAD), per-1K, per-1M." },
  { icon: BadgePercent, h: "Credits & Marketplace", d: "Billed ≠ list. Keep both." },
  { icon: FileWarning, h: "Providers rewrite history", d: "Re-read 7 days, log restatements." },
  { icon: KeyRound, h: "Some keys are manual", d: "Claude keys: Console only." },
  { icon: Split, h: "Shared gateways", d: "Need request metadata to split." },
  { icon: Coins, h: "Quotas shape the estate", d: "Google Cloud Platform (GCP) project links, Azure subscriptions." },
];

export function Watchouts() {
  return (
    <Section id="watchouts" index="11 · WATCH-OUTS" title="The hard parts">
      <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map(({ icon: Icon, h, d }) => (
          <div key={h} className="bg-white p-5">
            <Icon className="size-8 text-hm-red" aria-hidden />
            <p className="mt-4 font-semibold">{h}</p>
            <p className="text-sm text-muted-foreground">{d}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
