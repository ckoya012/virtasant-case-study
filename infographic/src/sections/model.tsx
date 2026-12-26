import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Logo, type LogoName } from "@/components/logo";
import { Section, Swipe, Tap } from "@/components/section";
import { EDGES, TABLES } from "@/data/content";
import { cn } from "@/lib/utils";

const GRAIN: [string, string][] = [
  ["Day", "25 Dec"],
  ["Channel", "Azure"],
  ["Team", "Trend Studio"],
  ["App", "sketch-gen"],
  ["Model", "gpt-4.1-mini"],
  ["Token type", "Input"],
  ["Matched by", "Tag"],
  ["Billed", "$0.0000128"],
];

/** One real line: bronze.azure_costs -> silver.cost_line -> gold.spend_daily, 25 Dec 2026. */
const STEPS: { logo: LogoName; title: string; value: string; lines: [string, string]; fill: string }[] = [
  { logo: "logos:azure-icon", title: "Azure's bill says", value: "C$0.0000183", lines: ["“gpt 4.1 mini Inp glbl Tokens”", "32 units"], fill: "bg-[#ead9cb]" },
  { logo: "logos:aws-s3", title: "Silver translates", value: "÷ 1.4339", lines: ["That day's Canadian dollar rate", "Tag app3102 is sketch-gen, Trend Studio"], fill: "bg-[#e4e4e4]" },
  { logo: "logos:aws-athena", title: "Gold counts", value: "$0.0000128", lines: ["32 input tokens of gpt-4.1-mini", "One row in spend_daily"], fill: "bg-[#f1e2b4]" },
];

function Journey() {
  return (
    <ol className="grid lg:grid-cols-3">
      {STEPS.map((s, i) => (
        <li key={s.title} className={cn("relative p-6 md:p-9", s.fill)}>
          <h3 className="text-xl font-semibold">{s.title}</h3>
          <p className="mt-4 text-4xl font-semibold tracking-tight">{s.value}</p>
          <p className="mt-4">{s.lines[0]}</p>
          <p>{s.lines[1]}</p>
          <Logo name={s.logo} className="absolute right-6 top-6 size-9 md:right-9 md:top-8" />
          {i < 2 && (
            <span className="absolute -bottom-5 left-1/2 z-10 grid size-10 -translate-x-1/2 place-items-center rounded-full bg-hm-red text-white lg:-right-5 lg:bottom-auto lg:left-auto lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0" aria-hidden>
              <ArrowRight className="size-5 rotate-90 lg:rotate-0" />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

const W = 1400;
const COL = { dim: 0, fact: 520, gold: 990 } as const;
const BW = { dim: 370, fact: 330, gold: 410 } as const;
const BH = 78;
/** The two fact tables show their columns, grouped as who, what, how much. */
const COLUMNS: Record<string, string[]> = {
  cost_line: ["usage_date, invoice_month", "team_env, app_id, scope_id, key_id", "model, token_type, tokens", "cost, currency, units_per_usd", "cost_usd, list_cost_usd", "attribution, bronze_row_key"],
  usage_line: ["usage_date", "team_env, app_id, scope_id, key_id", "model, input and output tokens", "requests, attribution"],
};
const heightOf = (id: string) => (COLUMNS[id] ? 86 + COLUMNS[id].length * 23 : BH);
const pos = (() => {
  const out: Record<string, { x: number; y: number; w: number }> = {};
  const n = { dim: 0, fact: 0, gold: 0 };
  for (const t of TABLES) {
    const i = n[t.tier]++;
    out[t.id] = { x: COL[t.tier], y: t.tier === "fact" ? 60 + i * 280 : 46 + i * 92, w: BW[t.tier] };
  }
  return out;
})();

function Schema() {
  const [sel, setSel] = useState<string | null>(null);
  const near = new Set(sel ? EDGES.filter((e) => e.includes(sel)).flat() : []);
  return (
    <div>
      <p className="no-print flex items-center gap-3">
        <Tap /> Click a table to see what it joins.
      </p>
      <Swipe />
      <div className="mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Schema diagram">
        <svg viewBox={`0 0 ${W} 600`} className="block w-full min-w-[1080px] font-sans">
          {(
            [
              [COL.dim, "Who, what and at what rate"],
              [COL.fact, "What happened"],
              [COL.gold, "What leaders ask"],
            ] as const
          ).map(([x, t]) => (
            <text key={t} x={x} y={22} fontSize={20} fontWeight={650} letterSpacing="-0.02em" fill="#222222">
              {t}
            </text>
          ))}
          {EDGES.map(([a, b]) => {
            const s = pos[a];
            const e = pos[b];
            const x1 = s.x + s.w;
            const y1 = s.y + heightOf(a) / 2;
            const y2 = e.y + heightOf(b) / 2;
            const mx = (x1 + e.x) / 2;
            const on = sel === a || sel === b;
            return <path key={a + b} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${e.x},${y2}`} fill="none" stroke={on ? "#e50010" : "#c9c1b7"} strokeWidth={on ? 3.5 : 2} className={cn("fade", sel && !on && "opacity-20")} />;
          })}
          {TABLES.map((t) => {
            const p = pos[t.id];
            const hero = t.id === "spend_daily";
            const dark = t.tier === "fact";
            const ink = dark || hero ? "#fff" : "#222222";
            return (
              <g
                key={t.id}
                role="button"
                tabIndex={0}
                aria-pressed={sel === t.id}
                aria-label={`${t.id}: one row is ${t.row}; key ${t.key}`}
                onClick={() => setSel(sel === t.id ? null : t.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSel(sel === t.id ? null : t.id);
                  }
                }}
                className={cn("fade cursor-pointer", sel && sel !== t.id && !near.has(t.id) && "opacity-25")}
              >
                <rect x={p.x} y={p.y} width={p.w} height={heightOf(t.id)} rx={4} fill={hero ? "#e50010" : dark ? "#222222" : "#f4f1ec"} />
                <text x={p.x + 18} y={p.y + (t.tier === "gold" ? 34 : 24)} fontSize={17} fontWeight={650} fill={ink}>
                  {t.id}
                </text>
                <text x={p.x + 18} y={p.y + (t.tier === "gold" ? 56 : 45)} fontSize={14.5} fill={ink}>
                  {t.row}
                </text>
                {t.tier !== "gold" && (
                  <text x={p.x + 18} y={p.y + 65} fontSize={13.5} fill={ink} opacity={0.85}>
                    Key: {t.key}
                  </text>
                )}
                {COLUMNS[t.id]?.map((c, i) => (
                  <text key={c} x={p.x + 18} y={p.y + 97 + i * 23} fontSize={14.5} fill={ink}>
                    {c}
                  </text>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function DataModel() {
  return (
    <Section id="model" title="How a bill becomes a row" lede="One real line from Azure's bill.">
      <Journey />

      <h3 className="display mt-24 text-3xl md:text-5xl">How the tables connect</h3>
      <p className="mt-4 max-w-3xl text-lg">Teams, apps and accounts carry dates, so a reorg does not change past months.</p>
      <div className="mt-8">
        <Schema />
      </div>
      <p className="mt-6">These six gold tables are keyed by grain_key. Four more watch the pipeline: month_close, restatements, dq_results and pipeline_health.</p>

      <h3 className="display mt-24 text-3xl md:text-5xl">One row of spend_daily</h3>
      <dl className="mt-8 grid grid-cols-2 gap-y-6 rounded-2xl bg-hm-sand p-6 sm:grid-cols-4 lg:grid-cols-8">
        {GRAIN.map(([label, v]) => (
          <div key={label}>
            <dt className="text-[15px]">{label}</dt>
            <dd className="mt-1 font-semibold leading-tight">{v}</dd>
          </div>
        ))}
      </dl>
      <h4 className="mt-14 text-2xl font-semibold tracking-tight">Why one row per day</h4>
      <ul className="mt-5 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Day", "The finest detail all six bills share"],
          ["Month", "Hides the day a cost jumped"],
          ["Hour", "OpenAI and Azure bill by day"],
          ["Request", "No provider bills per request"],
        ].map(([t, d], i) => (
          <li key={t} className={i ? undefined : "text-hm-red"}>
            <span className="block text-xl font-semibold">{t}</span>
            {d}
          </li>
        ))}
      </ul>
    </Section>
  );
}
