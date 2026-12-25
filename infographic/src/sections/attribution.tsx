import { Box, FolderKanban, KeyRound, Tag, UserX, Users } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Section } from "@/components/section";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CHANNELS } from "@/data/content";

const RUNGS = [
  { id: "api-key", icon: KeyRound, label: "Application programming interface (API) key", reach: ["openai", "anthropic"] },
  { id: "tag", icon: Tag, label: "Tag or label", reach: ["bedrock", "azure-openai", "vertex"] },
  { id: "resource-id", icon: Box, label: "App's own resource", reach: ["bedrock", "azure-openai"] },
  { id: "app-project", icon: FolderKanban, label: "App project", reach: ["gemini"] },
  { id: "team-scope", icon: Users, label: "Team only", reach: ["openai", "anthropic", "gemini", "bedrock", "azure-openai", "vertex"] },
  { id: "unattributed", icon: UserX, label: "No owner", reach: ["openai", "anthropic", "gemini", "bedrock", "azure-openai", "vertex"] },
];
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep"];
const SPEND = [180, 210, 240, 260, 300, 330];

export function Attribution() {
  const [basis, setBasis] = useState("asof");
  const max = Math.max(...SPEND);
  return (
    <Section id="attribution" index="05 · ATTRIBUTION" title="Every dollar to an owner" lede="First rung that finds an app wins. The rung is stored on the line." tone="paper">
      <div className="overflow-x-auto border border-border bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr>
              <th className="w-56 px-4 py-3 text-left font-mono text-[10px] uppercase tracking-widest text-muted-foreground">rung</th>
              {CHANNELS.map((c) => (
                <th key={c.id} className="px-2 py-3">
                  <span className="flex flex-col items-center gap-1">
                    <Logo name={c.logo} className="size-7" title={c.name} />
                    <span className="text-[11px] font-medium">{c.name}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RUNGS.map(({ id, icon: Icon, label, reach }, i) => (
              <tr key={id} className="border-t border-border">
                <th scope="row" className="px-4 py-3 text-left">
                  <span className="flex items-center gap-3">
                    <span className="grid size-7 place-items-center bg-hm-ink font-mono text-xs text-white">{i + 1}</span>
                    <Icon className="size-5 text-hm-red" aria-hidden />
                    <span className="font-semibold">{label}</span>
                  </span>
                </th>
                {CHANNELS.map((c) => {
                  const on = reach.includes(c.id);
                  const fallback = i >= 4;
                  return (
                    <td key={c.id} className="px-2 py-3 text-center">
                      <span
                        role="img"
                        aria-label={on ? `${c.name}: ${label}` : `${c.name}: not available`}
                        className={`mx-auto block size-4 rounded-full ${on ? (fallback ? "border-2 border-hm-grey" : "bg-hm-red") : "bg-hm-sand"}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-5 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-full bg-hm-red" /> finds the app
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-full border-2 border-hm-grey" /> fallback, flagged
        </span>
      </div>

      <div className="mt-14 grid gap-8 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h3 className="text-2xl font-bold">Reorgs without rebuilds</h3>
          <p className="mt-2 text-muted-foreground">Returns AI moved from Customer Care to Fulfillment on 1 July. Same keys.</p>
          <ToggleGroup type="single" value={basis} onValueChange={(v) => v && setBasis(v)} className="mt-5 flex-wrap justify-start gap-0 border border-hm-ink" aria-label="Attribution basis">
            <ToggleGroupItem value="asof" className="rounded-none px-4 data-[state=on]:bg-hm-ink data-[state=on]:text-white">
              As of usage day
            </ToggleGroupItem>
            <ToggleGroupItem value="current" className="rounded-none px-4 data-[state=on]:bg-hm-ink data-[state=on]:text-white">
              Current org
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="mt-5 flex gap-5 text-sm">
            <span className="flex items-center gap-2">
              <span className="size-3 bg-hm-ink" /> Customer Care · cc-2200
            </span>
            <span className="flex items-center gap-2">
              <span className="size-3 bg-hm-red" /> Fulfillment · cc-4200
            </span>
          </div>
        </div>
        <div className="flex h-56 items-end gap-3 border-b-2 border-hm-ink" role="img" aria-label={`Returns AI monthly spend, ${basis === "asof" ? "as of usage day" : "under the current org"}`}>
          {MONTHS.map((m, i) => (
            <div key={m} className="flex flex-1 flex-col items-center gap-2">
              <div
                className={`w-full transition-all duration-500 ${basis === "current" || i >= 3 ? "bg-hm-red" : "bg-hm-ink"}`}
                style={{ height: `${(SPEND[i] / max) * 180}px` }}
              />
              <span className="font-mono text-xs">{m}</span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
