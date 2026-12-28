import type { LogoName } from "@/components/logo"
import { Hint, Section } from "@/components/section"
import icons from "@/data/icons.json"
import { type Layer, LINEAGE, type Node, NODES, related, type Sample } from "@/data/lineage"
import { cn } from "@/lib/utils"

const W = 1400
const ROW = 37
const TOP = 58
const BOX = 30
const H = TOP + 9 * ROW + BOX - 8
/** Six columns: silver is lookups then lines, gold is answers then closed months. */
const COLS = [
  { x: 14, w: 196 },
  { x: 274, w: 180 },
  { x: 518, w: 132 },
  { x: 716, w: 112 },
  { x: 896, w: 206 },
  { x: 1246, w: 140 },
]
const LAYERS: { id: Layer; name: string; sub: string; x: number; w: number; fill: string }[] = [
  { id: "landing", name: "Landing", sub: "Original files", x: 0, w: 224, fill: "#ffffff" },
  { id: "bronze", name: "Bronze", sub: "The same data as rows", x: 260, w: 208, fill: "#d9c3b0" },
  {
    id: "silver",
    name: "Silver",
    sub: "One format, with an owner",
    x: 504,
    w: 338,
    fill: "#dcdcdc",
  },
  { id: "gold", name: "Gold", sub: "Tables for answers", x: 878, w: 522, fill: "#ecd9a0" },
]
const FILL = Object.fromEntries(LAYERS.map((l) => [l.id, l.fill])) as Record<Layer, string>
const place = (n: Node) => ({ ...COLS[n.col], y: TOP + n.row * ROW })
const byId = new Map(NODES.map((n) => [n.id, n]))

function edge(a: Node, b: Node) {
  const s = place(a)
  const e = place(b)
  if (a.col === b.col) return `M${s.x + s.w / 2},${s.y + BOX} V${e.y}`
  const x1 = s.x + s.w
  const y1 = s.y + BOX / 2
  const y2 = e.y + BOX / 2
  const mx = (x1 + e.x) / 2
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${e.x},${y2}`
}

function Mark({ name, x, y }: { name: LogoName; x: number; y: number }) {
  const icon = icons[name]
  return (
    <svg
      x={x}
      y={y}
      width={18}
      height={18}
      viewBox={`0 0 ${icon.width} ${icon.height}`}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: icon.body }}
    />
  )
}

function Lineage({ sel, onPick }: { sel: string | null; onPick: (id: string) => void }) {
  // Nothing chosen: every table and line shows, and none is red.
  const near = sel ? related(sel) : null
  const lines = LINEAGE.map(([a, b]) => ({
    key: `${a}>${b}`,
    d: edge(byId.get(a) as Node, byId.get(b) as Node),
    on: !!near && near.has(a) && near.has(b),
  }))
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Data lineage">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[1080px] font-sans">
        {LAYERS.map((l) => (
          <g key={l.id}>
            <rect x={l.x} y={0} width={l.w} height={H} fill="#f4f1ec" />
            <text x={l.x + 14} y={26} fontSize={25} className="svg-title" fill="#222222">
              {l.name}
            </text>
            <text x={l.x + 14} y={44} fontSize={14} fill="#222222">
              {l.sub}
            </text>
          </g>
        ))}
        {/* The chosen path is drawn last, over the rest. */}
        {[...lines.filter((l) => !l.on), ...lines.filter((l) => l.on)].map((l) => (
          <g key={l.key}>
            <path
              d={l.d}
              fill="none"
              stroke={l.on ? "#e50010" : "#a79d92"}
              strokeWidth={l.on ? 2 : 1.5}
              className={cn("fade", near && !l.on && "opacity-40")}
            />
            {l.on && (
              <path
                d={l.d}
                fill="none"
                stroke="#e50010"
                strokeWidth={4.5}
                strokeLinecap="round"
                className="flow"
              />
            )}
          </g>
        ))}
        {NODES.map((n) => {
          const p = place(n)
          const on = n.id === sel
          return (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={`${n.layer} ${n.id}: show its rows`}
              onClick={() => onPick(n.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  onPick(n.id)
                }
              }}
              className={cn("group cursor-pointer", on && "outline-none!")}
            >
              <rect
                x={p.x}
                y={p.y}
                width={p.w}
                height={BOX}
                fill={on ? "#e50010" : FILL[n.layer]}
                className={on ? undefined : "group-hover:stroke-hm-ink group-hover:stroke-2"}
              />
              {n.logo && !on && <Mark name={n.logo} x={p.x + 10} y={p.y + 6} />}
              <text
                x={p.x + (n.logo && !on ? 36 : 12)}
                y={p.y + 20}
                fontSize={16}
                fontWeight={600}
                fill={on ? "#fff" : "#222222"}
                className={cn("fade", near && !near.has(n.id) && "opacity-45")}
              >
                {n.id}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

const num = (v: number) =>
  v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 1000 ? 2 : 12 })

function Count({ s }: { s: Sample }) {
  const shown = num((s.rows ?? s.json ?? []).length)
  if (s.files)
    return (
      <>
        {shown} {s.json ? "records" : "rows"} from 1 of {num(s.files)} files
      </>
    )
  return (
    <>
      {shown} of {num(s.total ?? 0)} rows, {s.head?.length} of {s.width} columns
    </>
  )
}

function Rows({ s }: { s: Sample }) {
  if (s.json)
    return (
      <ol className="p-4 font-mono text-sm leading-6">
        {s.json.map((line, i) => (
          <li key={i} className="whitespace-pre pr-4">
            {line}
          </li>
        ))}
      </ol>
    )
  const rows = s.rows ?? []
  const right =
    s.head?.map((_, j) => typeof rows.find((r) => r[j] !== null)?.[j] === "number") ?? []
  return (
    <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
      <thead>
        <tr>
          {s.head?.map((h, j) => (
            <th
              key={h}
              scope="col"
              className={cn(
                "sticky top-0 bg-hm-ink px-3 py-2 font-medium text-white",
                right[j] && "text-right",
              )}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr
            key={i}
            className={i < (s.pinned ?? 0) ? "bg-[#fbd9d6] font-semibold" : "even:bg-hm-paper"}
          >
            {r.map((v, j) => (
              <td key={s.head?.[j]} className={cn("px-3 py-1.5", right[j] && "text-right")}>
                {v === null ? (
                  <span className="font-normal text-hm-grey">null</span>
                ) : typeof v === "number" ? (
                  num(v)
                ) : (
                  String(v)
                )}
              </td>
            ))}
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={s.head?.length} className="px-3 py-6">
              No rows yet.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

/** The panel keeps its size, so it can be brought into view before the new rows arrive. */
export const showRows = () =>
  document.getElementById("table-rows")?.scrollIntoView({ block: "nearest" })

export function Tables({ sel, onPick }: { sel: string | null; onPick: (id: string) => void }) {
  const n = sel ? byId.get(sel) : undefined
  return (
    <Section
      id="tables"
      title="Data lineage"
      lede="Every table from landing to gold, with sample rows."
    >
      <Hint swipe>
        Click a table to see its path and up to 100 of its rows. Click it again to clear.
      </Hint>
      <Lineage sel={sel} onPick={onPick} />
      <div id="table-rows" className="mt-6 scroll-mb-4 scroll-mt-20 border-b-2 border-hm-ink">
        <div
          className="flex h-32 flex-wrap content-center items-baseline justify-between gap-x-8 gap-y-1 md:h-16"
          aria-live="polite"
        >
          <p>
            {n && <span className="display mr-3 h4">{n.id}</span>}
            {n ? n.what : "No table selected."}
          </p>
          <p className="text-sm">{n && <Count s={n.sample} />}</p>
        </div>
        <div
          key={sel}
          tabIndex={0}
          role="region"
          aria-label={n ? `Sample rows of ${n.id}` : "Sample rows"}
          className="h-72 overflow-auto overscroll-x-contain"
        >
          {n && <Rows s={n.sample} />}
        </div>
      </div>
      <p className="note max-w-4xl">
        The pink row follows one Azure charge through the tables. Most rows run back from 24
        December 2026, so some are mock. Keys and account numbers are replaced with stand-ins.
      </p>
    </Section>
  )
}
