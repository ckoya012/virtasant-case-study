import { ChannelLogo, type LogoName } from "@/components/logo"
import { Section, Swipe } from "@/components/section"
import { CHANNELS, CONTAINERS, channel } from "@/data/content"
import { FLOWS, METHODS } from "@/data/lake"
import icons from "@/data/icons.json"

function Mark({ name, x, y, size }: { name: LogoName; x: number; y: number; size: number }) {
  const icon = icons[name]
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox={`0 0 ${icon.width} ${icon.height}`}
      dangerouslySetInnerHTML={{ __html: icon.body }}
      aria-hidden
    />
  )
}

const TOTAL = FLOWS.reduce((n, f) => n + f.usd, 0)
const H = 430
const GAP = 26
const SHADE: Record<string, string> = {
  key: "#222222",
  resource: "#6b6560",
  project: "#968d84",
  tag: "#b3a99d",
  team: "#e50010",
}

/** Channel -> how its cost was tied to an owner; ribbon thickness is dollars. */
const LAYOUT = (() => {
  const px = (v: number) => (v / TOTAL) * H
  const order = ["openai", "anthropic", "gemini", "vertex", "azure-openai", "bedrock"] as const
  const sum = (key: "from" | "to", id: string) =>
    FLOWS.filter((f) => f[key] === id).reduce((n, f) => n + f.usd, 0)
  let y = 10
  const left = Object.fromEntries(
    order.map((id) => {
      const top = y
      y += px(sum("from", id)) + GAP
      return [id, top]
    }),
  )
  y = 22
  const right = Object.fromEntries(
    METHODS.map((m) => {
      const top = y
      y += Math.max(4, px(sum("to", m.id))) + GAP + 5
      return [m.id, top]
    }),
  )
  return { px, order, sum, left, right }
})()

function Sankey() {
  const { px, order, sum, left, right } = LAYOUT
  const usedL: Record<string, number> = {}
  const usedR: Record<string, number> = {}
  return (
    <svg
      viewBox="0 -38 1000 628"
      className="w-full min-w-[720px] font-sans"
      role="img"
      aria-label={`Share of spend by how it was matched: ${METHODS.map((m) => `${m.name} ${((sum("to", m.id) / TOTAL) * 100).toFixed(1)}%`).join(", ")}`}
    >
      <g fontSize={17} fill="#222222">
        <text x={0} y={-20}>
          Who billed it
        </text>
        <text x={668} y={-20}>
          How I found the owner
        </text>
      </g>
      {FLOWS.map((f) => {
        const h = Math.max(3, px(f.usd))
        const y1 = left[f.from] + (usedL[f.from] ?? 0)
        const y2 = right[f.to] + (usedR[f.to] ?? 0)
        usedL[f.from] = (usedL[f.from] ?? 0) + h
        usedR[f.to] = (usedR[f.to] ?? 0) + h
        return (
          <path
            key={f.from + f.to}
            d={`M210,${y1} C430,${y1} 430,${y2} 650,${y2} V${y2 + h} C430,${y2 + h} 430,${y1 + h} 210,${y1 + h} Z`}
            fill={SHADE[f.to]}
          />
        )
      })}
      {order.map((id) => {
        const c = channel(id)
        const mid = left[id] + px(sum("from", id)) / 2
        return (
          <g key={id}>
            <Mark name={c.logo} x={0} y={mid - 14} size={28} />
            <text x={40} y={mid + 6} fontSize={18} fontWeight={600} fill="#222222">
              {c.name}
            </text>
          </g>
        )
      })}
      {METHODS.map((m) => {
        const v = sum("to", m.id)
        const mid = right[m.id] + Math.max(4, px(v)) / 2
        const pct = (v / TOTAL) * 100
        return (
          <text
            key={m.id}
            x={668}
            y={mid + 8}
            fontSize={18}
            fill={m.id === "team" ? "#e50010" : "#222222"}
          >
            <tspan fontSize={34} className="svg-title">
              {pct < 1 ? pct.toFixed(1) : Math.round(pct)}%
            </tspan>
            <tspan dx={12}>{m.name}</tspan>
          </text>
        )
      })}
    </svg>
  )
}

const NAME = [
  ["app2201", "App id, permanent"],
  ["care-bot", "Short name"],
  ["prod", "Environment"],
  ["01", "Key rotation"],
]

export function Owners() {
  return (
    <Section
      id="owners"
      title="How spend is tied to teams"
      lede="Share of spend by how its owner was found, 2025 and 2026. Mostly mock history."
      tone="sand"
    >
      <div className="grid gap-x-8 gap-y-16 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8 lg:pr-8">
          <Swipe />
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Spend by owner clue"
          >
            <Sankey />
          </div>
        </div>
        <table className="w-full self-start text-left lg:col-span-4">
          <thead>
            <tr className="table-head">
              <th className="pb-2">
                <span className="sr-only">Provider</span>
              </th>
              <th className="pb-2 font-normal">A team is a</th>
              <th className="pb-2 font-normal">An app is a</th>
            </tr>
          </thead>
          <tbody>
            {CHANNELS.map((c) => (
              <tr key={c.id} className="border-b border-hm-stone last:border-b-0">
                <th scope="row" className="w-20 py-3.5">
                  <ChannelLogo
                    logo={c.logo}
                    cloud={c.cloud}
                    onSand
                    className="size-8"
                    title={c.name}
                  />
                </th>
                <td className="py-3.5 pr-4 font-semibold">{CONTAINERS[c.id].team}</td>
                <td className="py-3.5">{CONTAINERS[c.id].app}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="display h3 part">Key naming convention</h3>
      {/* A real key's name, taken apart. */}
      <div
        className="part-body hidden items-start whitespace-nowrap text-[min(calc((100vw-5rem)/11.8),8.75rem)] md:flex"
        role="img"
        aria-label="Key name app2201--care-bot--prod--01: app id, short name, environment, rotation"
      >
        {NAME.map(([text, label], i) => (
          <span key={text} className="flex items-start">
            {i > 0 && <span className="figure text-[#b3a99d]">--</span>}
            <span className="flex flex-col">
              <span className="figure">{text}</span>
              <span className="mt-[0.12em] border-t-4 border-hm-red pt-2 text-base leading-tight">
                {label}
              </span>
            </span>
          </span>
        ))}
      </div>
      <dl className="part-body border-t-2 border-hm-ink md:hidden">
        {NAME.map(([text, label]) => (
          <div key={text} className="flex items-baseline justify-between gap-4 row">
            <dt className="figure text-[2.25rem]">{text}</dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}
