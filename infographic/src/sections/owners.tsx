import { Logo } from "@/components/logo";
import { Section, Swipe } from "@/components/section";
import { CHANNELS, CONTAINERS, channel } from "@/data/content";
import { FLOWS, METHODS } from "@/data/lake";
import icons from "@/data/icons.json";

const TOTAL = FLOWS.reduce((n, f) => n + f.usd, 0);
const H = 430;
const GAP = 26;
const SHADE: Record<string, string> = { key: "#222222", resource: "#6b6560", project: "#968d84", tag: "#bdb3a8", team: "#e50010" };

/** Channel -> how its cost was tied to an owner; ribbon thickness is dollars. */
const LAYOUT = (() => {
  const px = (v: number) => (v / TOTAL) * H;
  const order = ["openai", "anthropic", "gemini", "vertex", "azure-openai", "bedrock"] as const;
  const sum = (key: "from" | "to", id: string) => FLOWS.filter((f) => f[key] === id).reduce((n, f) => n + f.usd, 0);
  let y = 10;
  const left = Object.fromEntries(order.map((id) => { const top = y; y += px(sum("from", id)) + GAP; return [id, top]; }));
  y = 22;
  const right = Object.fromEntries(METHODS.map((m) => { const top = y; y += Math.max(4, px(sum("to", m.id))) + GAP + 5; return [m.id, top]; }));
  return { px, order, sum, left, right };
})();

function Sankey() {
  const { px, order, sum, left, right } = LAYOUT;
  const usedL: Record<string, number> = {};
  const usedR: Record<string, number> = {};
  return (
    <svg viewBox="0 0 1000 590" className="w-full min-w-[720px] font-sans" role="img" aria-label={`Share of spend by how it was matched: ${METHODS.map((m) => `${m.name} ${((sum("to", m.id) / TOTAL) * 100).toFixed(1)}%`).join(", ")}`}>
      {FLOWS.map((f) => {
        const h = Math.max(3, px(f.usd));
        const y1 = left[f.from] + (usedL[f.from] ?? 0);
        const y2 = right[f.to] + (usedR[f.to] ?? 0);
        usedL[f.from] = (usedL[f.from] ?? 0) + h;
        usedR[f.to] = (usedR[f.to] ?? 0) + h;
        return <path key={f.from + f.to} d={`M210,${y1} C430,${y1} 430,${y2} 650,${y2} V${y2 + h} C430,${y2 + h} 430,${y1 + h} 210,${y1 + h} Z`} fill={SHADE[f.to]} opacity={f.to === "team" ? 1 : 0.8} />;
      })}
      {order.map((id) => {
        const c = channel(id);
        const mid = left[id] + px(sum("from", id)) / 2;
        const icon = icons[c.logo];
        return (
          <g key={id}>
            <svg x={0} y={mid - 14} width={28} height={28} viewBox={`0 0 ${icon.width} ${icon.height}`} dangerouslySetInnerHTML={{ __html: icon.body }} aria-hidden />
            <text x={40} y={mid + 6} fontSize={17} fontWeight={600} fill="#222222">
              {c.name}
            </text>
          </g>
        );
      })}
      {METHODS.map((m) => {
        const v = sum("to", m.id);
        const mid = right[m.id] + Math.max(4, px(v)) / 2;
        const pct = (v / TOTAL) * 100;
        return (
          <text key={m.id} x={668} y={mid + 8} fontSize={18} fill={m.id === "team" ? "#e50010" : "#222222"}>
            <tspan fontSize={26} fontWeight={650}>
              {pct < 1 ? pct.toFixed(1) : Math.round(pct)}%
            </tspan>
            <tspan dx={12}>{m.name}</tspan>
          </text>
        );
      })}
    </svg>
  );
}

const NAME = [
  ["app2201", "App id, permanent"],
  ["care-bot", "Short name"],
  ["prod", "Environment"],
  ["01", "Key rotation"],
];

export function Owners() {
  return (
    <Section id="owners" title="How spend is tied to teams" lede="Share of spend by how its owner was found, 2025 and 2026. Mostly mock history." tone="paper">
      <div className="grid items-center gap-14 lg:grid-cols-[1.5fr_1fr]">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Spend by owner clue">
          <Swipe />
          <Sankey />
        </div>
        <div>
          <h3 className="text-2xl font-semibold tracking-tight">Pulumi sets every name in advance</h3>
          <div className="mt-6 flex flex-wrap gap-x-1.5 gap-y-4" role="img" aria-label="Key name app2201--care-bot--prod--01: app id, short name, environment, rotation">
            {NAME.map(([text, label]) => (
              <span key={text} className="flex flex-col gap-2">
                <span className="rounded-lg bg-white px-3 py-2 text-xl font-semibold">{text}</span>
                <span className="text-sm">{label}</span>
              </span>
            ))}
          </div>
          <table className="mt-10 w-full text-left">
            <thead>
              <tr className="text-[15px]">
                <th className="pb-2 font-medium">
                  <span className="sr-only">Provider</span>
                </th>
                <th className="pb-2 font-medium">A team is a</th>
                <th className="pb-2 font-medium">An app is a</th>
              </tr>
            </thead>
            <tbody>
              {CHANNELS.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="py-1.5">
                    <Logo name={c.logo} className="size-7" title={c.name} />
                  </th>
                  <td className="py-1.5 font-semibold">{CONTAINERS[c.id].team}</td>
                  <td className="py-1.5">{CONTAINERS[c.id].app}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}
