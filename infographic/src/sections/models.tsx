import { Logo } from "@/components/logo";
import { Section } from "@/components/section";
import { channel } from "@/data/content";

// Raw strings exactly as each channel reports them in live silver (model_raw), Dec 2026.
// Gemini rows wait for the first GCP billing export, so that hub shows the SKU text the SQL parses.
const HUBS = [
  { model: "gpt-4.1-mini", label: "same model", status: "live", spokes: [["openai", "gpt-4.1-mini-2025-04-14"], ["azure-openai", "gpt-4.1-mini"]] },
  { model: "claude-haiku", label: "same family", status: "live", spokes: [["anthropic", "claude-haiku-5-5 → 5.5"], ["bedrock", "Claude Haiku 4.5 → 4.5"]] },
  { model: "nova-micro", label: "same model", status: "live", spokes: [["bedrock", "Nova Micro"]] },
  { model: "gemini-3.5-flash-lite", label: "same model", status: "export pending", spokes: [["gemini", "Gemini 3.5 Flash Lite Input"], ["vertex", "Gemini 3.5 Flash Lite Input"]] },
];
const STEPS = ["drop routing prefix", "split CamelCase", "spaces → dashes", "drop version date", "lowercase", "look up models.yaml"];

export function Models() {
  return (
    <Section id="same-model" index="06 · SAME MODEL" title="Many spellings, one model" lede="Vendor = who made it. Channel = who sold it.">
      <div className="grid gap-px bg-border md:grid-cols-2 xl:grid-cols-4">
        {HUBS.map((h) => (
          <div key={h.model} className="relative flex flex-col bg-white p-6">
            <span className={`absolute right-3 top-3 font-mono text-[10px] uppercase tracking-widest ${h.status === "live" ? "text-hm-red" : "text-muted-foreground"}`}>{h.status}</span>
            <div className="mt-4 flex flex-col gap-2">
              {h.spokes.map(([c, raw]) => (
                <div key={c + raw} className="flex items-center gap-2">
                  <Logo name={channel(c).logo} className="size-6" title={channel(c).name} />
                  <span className="truncate border border-dashed border-hm-stone px-2 py-1 font-mono text-xs" title={raw}>
                    {raw}
                  </span>
                </div>
              ))}
            </div>
            <div className="my-4 flex justify-center" aria-hidden>
              <svg width="24" height="34" viewBox="0 0 24 34">
                <path d="M12 0v28M4 22l8 8 8-8" fill="none" stroke="#e50010" strokeWidth="2.5" />
              </svg>
            </div>
            <div className="bg-hm-ink p-4 text-center text-white">
              <p className={`font-mono font-semibold ${h.model.length > 16 ? "text-base" : "text-lg"}`}>{h.model}</p>
              <p className="font-mono text-[11px] uppercase tracking-widest text-white/60">{h.label}</p>
            </div>
          </div>
        ))}
      </div>
      <ol className="mt-8 flex flex-wrap items-center gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <span className="text-hm-red">→</span>}
            <span className={`border px-3 py-1.5 font-mono text-xs ${i === STEPS.length - 1 ? "border-hm-red bg-hm-red text-white" : "border-hm-ink"}`}>{s}</span>
          </li>
        ))}
        <li className="ml-2 text-sm text-muted-foreground">unknown → kept, flagged by Great Expectations (GX)</li>
      </ol>
    </Section>
  );
}
