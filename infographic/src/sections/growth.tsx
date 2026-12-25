import { Check, Circle } from "lucide-react";
import { useState } from "react";
import { Section } from "@/components/section";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const PLAYS: Record<string, { label: string; steps: [string, boolean][] }> = {
  provider: {
    label: "New provider",
    steps: [["sources.py entry", false], ["collector → landing", false], ["1 silver Structured Query Language (SQL) file", false], ["registry containers", false], ["contracts", true], ["attribution", true], ["foreign exchange (FX)", true], ["gold", true], ["Great Expectations (GX) checks", true], ["alarms", true], ["dashboard", true]],
  },
  model: { label: "New model", steps: [["flows in, flagged", true], ["Great Expectations (GX) lists it", true], ["1 line in models.yaml", false], ["prices + drivers", true]] },
  cloud: { label: "Known model, new cloud", steps: [["already in the bill", true], ["attribution unchanged", true], ["catalog alias", false]] },
};

export function Growth() {
  const [play, setPlay] = useState("provider");
  const p = PLAYS[play];
  return (
    <Section id="growth" index="12 · NEXT QUARTER" title="A new provider shows up" lede="Black = work. Red = already automatic." tone="paper">
      <ToggleGroup type="single" value={play} onValueChange={(v) => v && setPlay(v)} className="flex-wrap justify-start gap-0 border border-hm-ink" aria-label="Scenario">
        {Object.entries(PLAYS).map(([k, v]) => (
          <ToggleGroupItem key={k} value={k} className="rounded-none px-4 data-[state=on]:bg-hm-ink data-[state=on]:text-white">
            {v.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ol className="mt-8 flex flex-wrap items-center gap-2" aria-live="polite">
        {p.steps.map(([s, auto], i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <span className="h-0.5 w-4 bg-hm-stone" aria-hidden />}
            <span className={`flex items-center gap-2 px-3 py-2 text-sm font-medium ${auto ? "bg-hm-red text-white" : "bg-hm-ink text-white"}`}>
              {auto ? <Check className="size-4" aria-hidden /> : <Circle className="size-4" aria-hidden />}
              {s}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-6 font-mono text-sm text-muted-foreground">
        {p.steps.filter(([, a]) => !a).length} to do · {p.steps.filter(([, a]) => a).length} automatic
      </p>
    </Section>
  );
}
