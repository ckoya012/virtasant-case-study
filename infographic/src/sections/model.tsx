import { AppWindow, Building2, CalendarDays, Coins, Cpu, Plug, Tag } from "lucide-react";
import { useState } from "react";
import { Section } from "@/components/section";
import { cn } from "@/lib/utils";

type T = { id: string; x: number; y: number; one: string; keys: string; star?: boolean };
const W = 250;
const H = 50;
const TABLES: T[] = [
  { id: "dim_team_env", x: 10, y: 10, one: "team env × date range", keys: "team_env, valid_from" },
  { id: "dim_app", x: 10, y: 80, one: "app owner × date range", keys: "app_id, valid_from" },
  { id: "dim_scope", x: 10, y: 150, one: "account / project / resource → team env", keys: "platform, scope_id" },
  { id: "dim_key", x: 10, y: 220, one: "key id → app, from/to", keys: "provider, key_id" },
  { id: "dim_model", x: 10, y: 290, one: "alias → canonical model", keys: "alias" },
  { id: "fx_daily", x: 10, y: 360, one: "currency × day", keys: "currency, rate_date" },
  { id: "cost_line", x: 395, y: 115, one: "one billed line", keys: "line_id" },
  { id: "usage_line", x: 395, y: 255, one: "one vendor usage-report line", keys: "line_id" },
  { id: "spend_daily", x: 780, y: 10, one: "day × channel × team env × app × model × token × attribution", keys: "grain_key", star: true },
  { id: "usage_daily", x: 780, y: 80, one: "day × channel × team env × app × model", keys: "grain_key" },
  { id: "model_unit_cost_daily", x: 780, y: 150, one: "day × channel × model", keys: "grain_key" },
  { id: "spend_monthly", x: 780, y: 220, one: "month × channel × team env × app × model", keys: "grain_key" },
  { id: "budget_monthly", x: 780, y: 290, one: "team env × month", keys: "grain_key" },
  { id: "reconciliation_daily", x: 780, y: 360, one: "day × channel × team env × model", keys: "grain_key" },
];
const EDGES: [string, string][] = [
  ...["dim_team_env", "dim_app", "dim_scope", "dim_key", "dim_model", "fx_daily"].map((d) => [d, "cost_line"] as [string, string]),
  ...["dim_team_env", "dim_app", "dim_scope", "dim_key", "dim_model"].map((d) => [d, "usage_line"] as [string, string]),
  ...["spend_daily", "model_unit_cost_daily", "spend_monthly", "budget_monthly", "reconciliation_daily"].map((g) => ["cost_line", g] as [string, string]),
  ...["usage_daily", "model_unit_cost_daily", "spend_monthly", "reconciliation_daily"].map((g) => ["usage_line", g] as [string, string]),
];
const byId = Object.fromEntries(TABLES.map((t) => [t.id, t]));

const GRAIN = [
  { icon: CalendarDays, g: "day" },
  { icon: Plug, g: "channel" },
  { icon: Building2, g: "team env" },
  { icon: AppWindow, g: "app" },
  { icon: Cpu, g: "model" },
  { icon: Coins, g: "token type" },
  { icon: Tag, g: "attribution" },
];

export function DataModel() {
  const [sel, setSel] = useState("spend_daily");
  const near = new Set(EDGES.filter(([a, b]) => a === sel || b === sel).flat());
  const t = byId[sel];
  return (
    <Section id="model" index="03 · DATA MODEL" title="Dated dimensions, two facts, gold" lede="Money and usage never share a row. Click a table.">
      <div className="overflow-x-auto border border-border bg-white">
        <svg viewBox="0 0 1040 448" className="min-w-[860px]" role="group" aria-label="Schema diagram">
          {["DIMENSIONS · SILVER, DATED", "FACTS · SILVER", "GOLD"].map((l, i) => (
            <text key={l} x={[10, 395, 780][i]} y={14} className="font-mono text-[10px] tracking-[0.2em]" fill="#e50010">
              {l}
            </text>
          ))}
          <g transform="translate(0 28)">
          {EDGES.map(([a, b]) => {
            const s = byId[a];
            const e = byId[b];
            const on = a === sel || b === sel;
            const x1 = s.x + W;
            const y1 = s.y + H / 2;
            const x2 = e.x;
            const y2 = e.y + H / 2;
            const mx = (x1 + x2) / 2;
            return (
              <path
                key={`${a}-${b}`}
                d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                fill="none"
                stroke={on ? "#e50010" : "#d6cfc6"}
                strokeWidth={on ? 2.5 : 1.2}
              />
            );
          })}
          {TABLES.map((x) => {
            const on = x.id === sel;
            const rel = near.has(x.id);
            return (
              // biome-ignore lint/a11y/useSemanticElements: an SVG group acting as a button
              <g
                key={x.id}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${x.id}: ${x.one}`}
                onClick={() => setSel(x.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(x.id))}
                className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-hm-red"
                opacity={on || rel || sel === "" ? 1 : 0.45}
              >
                <rect x={x.x} y={x.y} width={W} height={H} fill={on ? "#222222" : "#ffffff"} stroke={x.star ? "#e50010" : on ? "#222222" : "#d6cfc6"} strokeWidth={x.star ? 2 : 1.2} />
                {x.star && <rect x={x.x} y={x.y} width={5} height={H} fill="#e50010" />}
                <text x={x.x + 14} y={x.y + 20} className="font-mono text-[13px] font-semibold" fill={on ? "#ffffff" : "#222222"}>
                  {x.id}
                  {x.star ? "  ★" : ""}
                </text>
                <text x={x.x + 14} y={x.y + 38} className="text-[10.5px]" fill={on ? "#ffffffb3" : "#6b6560"}>
                  {x.one.length > 44 ? `${x.one.slice(0, 43)}…` : x.one}
                </text>
              </g>
            );
          })}
          </g>
        </svg>
      </div>
      <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-l-4 border-hm-red bg-hm-paper px-5 py-4" aria-live="polite">
        <span className="font-mono text-lg font-semibold">{t.id}</span>
        <span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">one row = </span>
          {t.one}
        </span>
        <span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">key </span>
          <code className="font-mono text-sm">{t.keys}</code>
        </span>
        <span className="text-sm text-muted-foreground">
          linked to {near.size - 1} {near.size - 1 === 1 ? "table" : "tables"}
        </span>
      </div>

      <h3 className="mt-14 text-2xl font-bold">The central grain</h3>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {GRAIN.map(({ icon: Icon, g }, i) => (
          <span key={g} className="flex items-center gap-2">
            {i > 0 && <span className="text-2xl font-light text-hm-red">×</span>}
            <span className={cn("flex items-center gap-2 border-2 border-hm-ink px-3 py-2 font-semibold", i === 0 && "bg-hm-ink text-white")}>
              <Icon className="size-5" aria-hidden /> {g}
            </span>
          </span>
        ))}
      </div>
      <div className="mt-6 grid gap-px bg-border sm:grid-cols-3">
        {[
          ["Not hourly", "OpenAI costs and the Azure FinOps Open Cost and Usage Specification (FOCUS) export are daily."],
          ["Not per request", "No bill prices a request."],
          ["Not per key", "Keys rotate. Apps don't."],
        ].map(([h, d]) => (
          <div key={h} className="bg-white p-5">
            <p className="font-semibold">{h}</p>
            <p className="text-sm text-muted-foreground">{d}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
