import { useState } from "react";
import { Section } from "@/components/section";
import { Slider } from "@/components/ui/slider";

const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v).toFixed(0)}`;

/** Same arithmetic as gold.spend_monthly per row and the dashboard's decomposition() for the totals. */
function bridge(tA1: number, tB1: number, priceChange: number, fresh: number) {
  const rows = [
    { t0: 100, s0: 50, t1: tA1, s1: tA1 * 0.5 },
    { t0: 20, s0: 100, t1: tB1, s1: tB1 * 5 * (1 + priceChange / 100) },
    { t0: 0, s0: 0, t1: 0, s1: fresh },
  ];
  let S0 = 0, S1 = 0, rowVol = 0, price = 0, newUsd = 0, stopped = 0, c0 = 0, c1 = 0, base0 = 0;
  for (const r of rows) {
    S0 += r.s0;
    S1 += r.s1;
    if (r.t0 === 0 && r.s0 === 0) newUsd += r.s1;
    else if (r.t1 === 0 && r.s1 === 0) stopped -= r.s0;
    else if (r.t0 > 0 && r.t1 > 0) {
      rowVol += (r.t1 - r.t0) * (r.s0 / r.t0);
      price += r.t1 * (r.s1 / r.t1 - r.s0 / r.t0);
      c0 += r.t0;
      c1 += r.t1;
      base0 += r.s0;
    }
  }
  const volume = c0 ? (c1 - c0) * (base0 / c0) : 0;
  const parts: [string, number][] = [["Volume", volume], ["Mix", rowVol - volume], ["Price", price], ["New", newUsd], ["Stopped", stopped]];
  // Each effect floats from where the previous one ended.
  const steps: Bar[] = [];
  let level = S0;
  for (const [name, v] of parts) {
    steps.push({ name, lo: Math.min(level, level + v), hi: Math.max(level, level + v), v, kind: v > 0.5 ? "up" : v < -0.5 ? "down" : "flat" });
    level += v;
  }
  const bars: Bar[] = [{ name: "Last month", lo: 0, hi: S0, kind: "base" }, ...steps, { name: "This month", lo: 0, hi: S1, kind: "base" }];
  return { S0, S1, parts, bars };
}

type Bar = { name: string; lo: number; hi: number; v?: number; kind: "base" | "up" | "down" | "flat" };

export function Drivers() {
  const [a, setA] = useState(120);
  const [b, setB] = useState(30);
  const [p, setP] = useState(0);
  const [n, setN] = useState(0);
  const { S0, S1, parts, bars } = bridge(a, b, p, n);
  const max = Math.max(...bars.map((x) => x.hi)) * 1.12;
  const top = [...parts].sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0];
  const controls: [string, number, (v: number) => void, number, number, string][] = [
    ["Cheap model tokens", a, setA, 40, 200, `${a}M`],
    ["Pricey model tokens", b, setB, 0, 80, `${b}M`],
    ["Pricey model price", p, setP, -50, 50, `${p > 0 ? "+" : ""}${p}%`],
    ["New app", n, setN, 0, 400, usd(n)],
  ];
  return (
    <Section id="drivers" index="08 · DRIVERS" title="Why spend moved" lede="Volume, mix, price, new, stopped. Exact, checked by Great Expectations (GX).">
      <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-7">
          {controls.map(([label, v, set, min, maxV, shown]) => (
            <div key={label}>
              <div className="mb-3 flex justify-between text-sm">
                <span className="font-semibold">{label}</span>
                <span className="font-mono">{shown}</span>
              </div>
              <Slider value={[v]} min={min} max={maxV} step={1} onValueChange={([x]) => set(x)} aria-label={label} />
            </div>
          ))}
          <p className="border-l-4 border-hm-red pl-4 text-lg font-semibold" aria-live="polite">
            {Math.abs(S1 - S0) < 0.5 ? "Flat." : `${S1 > S0 ? "Up" : "Down"} ${usd(Math.abs(S1 - S0))}, mostly ${top[0].toLowerCase()}.`}
          </p>
        </div>
        <div className="flex h-80 items-stretch gap-3 border-b-2 border-hm-ink pb-0" role="img" aria-label="Spend bridge">
          {bars.map((x) => (
            <div key={x.name} className="relative flex-1">
              <div
                className={`absolute inset-x-0 transition-all duration-300 ${x.kind === "base" ? "bg-hm-ink" : x.kind === "up" ? "bg-hm-red" : x.kind === "down" ? "bg-hm-stone" : "bg-hm-sand"}`}
                style={{ bottom: `${(x.lo / max) * 100}%`, height: `max(2px, ${((x.hi - x.lo) / max) * 100}%)` }}
              />
              <span className="absolute inset-x-0 text-center font-mono text-xs font-semibold" style={{ bottom: `calc(${(x.hi / max) * 100}% + 4px)` }}>
                {x.v === undefined ? usd(x.hi) : Math.abs(x.v) < 0.5 ? "0" : `${x.v > 0 ? "+" : ""}${usd(x.v)}`}
              </span>
              <span className="absolute -bottom-7 inset-x-0 text-center text-xs">{x.name}</span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
