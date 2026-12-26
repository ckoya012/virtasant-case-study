import type { ReactNode } from "react";
import breakdown from "@/assets/dashboard/breakdown.webp";
import drivers from "@/assets/dashboard/drivers.webp";
import overview from "@/assets/dashboard/overview.webp";
import trust from "@/assets/dashboard/trust.webp";
import { Logo } from "@/components/logo";
import { Section, Shot } from "@/components/section";
import { channel } from "@/data/content";
import { BRIDGE, MONTHS, PRICES, SPLITS, WASTE } from "@/data/lake";
import { cn } from "@/lib/utils";

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const k = (v: number) => `$${(v / 1000).toFixed(1)}K`;

function Answer({ q, a, className, children }: { q: string; a: string; className?: string; children: ReactNode }) {
  return (
    <article className={cn("flex min-w-0 flex-col rounded-3xl bg-hm-paper p-6 md:p-9", className)}>
      <h3 className="text-lg font-medium">{q}</h3>
      <p className="mt-1 text-2xl font-semibold tracking-tight md:text-[2rem] md:leading-tight">{a}</p>
      <div className="mt-auto pt-8">{children}</div>
    </article>
  );
}

function Spend() {
  const max = 10_400;
  return (
    <svg viewBox="0 0 600 290" className="w-full" role="img" aria-label={`Monthly AI spend, 2026: ${MONTHS.map((m) => `${m.m} ${k(m.direct + m.cloud)}`).join(", ")}`}>
      {MONTHS.map((m, i) => {
        const x = i * 54.5;
        const d = (m.direct / max) * 220;
        const c = (m.cloud / max) * 220;
        const last = i === MONTHS.length - 1;
        return (
          <g key={m.m}>
            <rect x={x} y={250 - d} width={42} height={d} fill="#222222" />
            <rect x={x} y={250 - d - c - 2} width={42} height={c} fill="#e50010" />
            {(last || i === 0) && (
              <text x={x + 21} y={250 - d - c - 12} textAnchor="middle" fontSize={16} fontWeight={650} fill="#222222">
                {k(m.direct + m.cloud)}
              </text>
            )}
            <text x={x + 21} y={276} textAnchor="middle" fontSize={15} fill="#222222">
              {m.m}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Bridge() {
  const px = (v: number) => (v / 10_400) * 220;
  const starts = BRIDGE.map((_, i) => BRIDGE.slice(0, i).reduce((n, b) => (b.total ? b.usd : n + b.usd), 0));
  return (
    <svg viewBox="0 0 600 290" className="w-full" role="img" aria-label={`January to November: ${BRIDGE.map((b) => `${b.name} ${usd(b.usd)}`).join(", ")}`}>
      {BRIDGE.map((b, i) => {
        const top = b.total ? b.usd : starts[i] + b.usd;
        return (
          <g key={b.name}>
            <rect x={i * 152} y={250 - px(top)} width={136} height={px(b.usd)} fill={b.total ? "#222222" : "#e50010"} />
            <text x={i * 152 + 68} y={250 - px(top) - 11} textAnchor="middle" fontSize={20} fontWeight={650} fill="#222222">
              {b.total ? k(b.usd) : `+${usd(b.usd)}`}
            </text>
            <text x={i * 152 + 68} y={278} textAnchor="middle" fontSize={17} fill="#222222">
              {b.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Prices() {
  return (
    <table className="w-full text-left">
      <caption className="sr-only">Price per million input and output tokens for the same model on two channels</caption>
      <thead className="text-[15px]">
        <tr>
          <th className="pb-3 font-medium">Same model</th>
          <th className="pb-3 font-medium">Per 1M tokens, in / out</th>
          <th className="pb-3 text-right font-medium">Gap</th>
        </tr>
      </thead>
      <tbody>
        {PRICES.map((p) => (
          <tr key={p.model} className="align-middle">
            <th scope="row" className="py-3 pr-3 font-semibold">
              {p.model}
            </th>
            <td className="py-3">
              {[p.a, p.b].map(([id, i, o]) => (
                <span key={id} className="flex items-center gap-2 whitespace-nowrap py-0.5 text-[15px] tabular-nums md:text-base">
                  <Logo name={channel(id).logo} className="size-5" title={channel(id).name} />${i.toFixed(2)} / ${o.toFixed(2)}
                </span>
              ))}
            </td>
            <td className={`py-3 text-right text-2xl font-semibold ${p.gap === "+10%" ? "text-hm-red" : ""}`}>{p.gap}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Split({ by, rows }: { by: string; rows: [string, number][] }) {
  const max = Math.max(...rows.map((r) => r[1]));
  return (
    <div>
      <h4 className="font-semibold">{by}</h4>
      <ul className="mt-3 space-y-2.5">
        {rows.map(([name, v], i) => (
          <li key={name}>
            <span className="flex justify-between gap-3 text-[15px]">
              {name} <span className="font-semibold tabular-nums">{k(v)}</span>
            </span>
            <span className={cn("mt-1 block h-2.5", i === rows.length - 1 ? "bg-hm-stone" : "bg-hm-ink")} style={{ width: `${(v / max) * 100}%` }} aria-hidden />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Waste() {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.4fr]">
      <div className="grid grid-cols-[repeat(20,1fr)] gap-1" role="img" aria-label="100 squares, two of them red: $201 of $9,803">
        {Array.from({ length: 100 }, (_, i) => (
          <span key={i} className={cn("aspect-square", i < 2 ? "bg-hm-red" : "bg-hm-stone")} />
        ))}
      </div>
      <ul className="space-y-2">
        {WASTE.filter((w) => w.usd > 0).map((w) => (
          <li key={w.what} className="grid grid-cols-[5rem_1fr] items-baseline gap-3">
            <span className={"text-right text-2xl font-semibold tabular-nums text-hm-red"}>${w.usd}</span>
            <span>{w.what}</span>
          </li>
        ))}
        <li className="grid grid-cols-[5rem_1fr] items-baseline gap-3">
          <span className="text-right text-2xl font-semibold tabular-nums">$0</span>
          <span>Calls with no team, retired keys, development and test</span>
        </li>
      </ul>
    </div>
  );
}

export function Answers() {
  return (
    <Section id="answers" title="Leadership's four questions" lede="2026 figures: mock history sent through the real pipeline.">
      <div className="grid gap-5 lg:grid-cols-2">
        <Answer q="What are we spending?" a="$9.8K in November, up from $6.4K in January" className="lg:col-span-2">
          <div className="grid gap-12 xl:grid-cols-[1fr_1.25fr]">
            <div>
              <h4 className="mb-4 flex flex-wrap gap-x-6 gap-y-1 font-semibold">
                By channel
                <span className="flex items-center gap-2 text-[15px] font-normal">
                  <span className="size-3.5 bg-hm-red" /> Through a cloud
                </span>
                <span className="flex items-center gap-2 text-[15px] font-normal">
                  <span className="size-3.5 bg-hm-ink" /> Direct
                </span>
              </h4>
              <Spend />
            </div>
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
              <p className="text-[15px] sm:col-span-3">January to November 2026</p>
              {SPLITS.map((x) => (
                <Split key={x.by} {...x} />
              ))}
            </div>
          </div>
        </Answer>
        <Answer q="Is usage driving it up?" a="Half of it. Pricier models did the rest">
          <Bridge />
          <p className="mt-3 text-[15px]">The same model cost the same in both months.</p>
        </Answer>
        <Answer q="Which channel has the best price?" a="Claude Haiku costs 10% more on Bedrock">
          <Prices />
        </Answer>
        <Answer q="Where is the waste?" a="2% of November spend is worth reviewing" className="lg:col-span-2">
          <Waste />
        </Answer>
      </div>

      <h3 className="display mt-24 text-3xl md:text-5xl">The dashboard</h3>
      <Shot src={overview} alt="Dashboard overview: spend, budget, tokens and attribution" className="mt-8 bg-hm-sand p-2 md:p-3" imgClassName="aspect-[2000/1250]" />
      <div className="mt-10 grid gap-5 sm:grid-cols-3">
        {[
          { src: breakdown, t: "Who spends it", alt: "Dashboard: spend by department, team and app" },
          { src: drivers, t: "Why it changed", alt: "Dashboard: why spend changed month over month" },
          { src: trust, t: "Does it match the bill", alt: "Dashboard: usage API compared with the bill, day by day" },
        ].map((s) => (
          <Shot key={s.t} src={s.src} alt={s.alt} title={s.t} className="bg-hm-sand p-2" imgClassName="aspect-[16/8.6] object-cover object-left-top" />
        ))}
      </div>
    </Section>
  );
}
