import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Loading placeholders that have the shape of what they stand in for: a bar chart's skeleton is
 * bars over a baseline, a donut's is a ring, a heatmap's a grid of cells, at the same size as the
 * real thing, so nothing moves when it arrives. Used by every chart until its first paint (echart.tsx)
 * and by the page while gold loads (app/page.tsx). Still under prefers-reduced-motion.
 */

export type ChartKind =
  | "bar"
  | "hbar"
  | "line"
  | "area"
  | "pie"
  | "treemap"
  | "heatmap"
  | "scatter"
  | "strip"

const pulse = "animate-pulse motion-reduce:animate-none"
const ink = "bg-foreground/[0.07]"

/** How many rows and columns a chart draws (its category axes), so its skeleton has the same rhythm. */
export type ChartShape = { rows?: number; cols?: number }
export function chartShapeOf(option: Record<string, unknown>): ChartShape {
  const n = (axis: unknown) => {
    const a = (Array.isArray(axis) ? axis[0] : axis) as { data?: unknown[] } | undefined
    return Array.isArray(a?.data) ? a.data.length : undefined
  }
  return { rows: n(option.yAxis), cols: n(option.xAxis) }
}

/** The kind of chart an ECharts option draws, from its first series and axes. */
export function chartKindOf(option: Record<string, unknown>): ChartKind {
  const series = (Array.isArray(option.series) ? option.series : [option.series]) as
    | { type?: string; areaStyle?: unknown }[]
    | undefined
  const first = series?.[0]
  const y = option.yAxis as { type?: string } | undefined
  switch (first?.type) {
    case "pie":
      return "pie"
    case "treemap":
      return "treemap"
    case "heatmap":
      return "heatmap"
    case "scatter":
      return "scatter"
    case "line":
      return first.areaStyle ? "area" : "line"
    case "bar":
      return !Array.isArray(y) && y?.type === "category" ? "hbar" : "bar"
    default:
      return "bar"
  }
}

const BARS = [42, 58, 51, 66, 47, 72, 63, 80, 55, 69, 76, 61, 84, 70, 88, 64, 78, 92, 73, 85]
const ROWS = [92, 78, 70, 61, 55, 47, 40, 34, 27, 21, 16, 12]

/** One chart's placeholder, `height` tall like the chart, with its legend row when it has one. */
export function ChartSkeleton({
  kind,
  height,
  legend = false,
  shape: dims = {},
  className,
}: {
  kind: ChartKind
  height: number
  legend?: boolean
  /** Rows and columns of the real chart, when known (chartShapeOf). */
  shape?: ChartShape
  className?: string
}) {
  return (
    <div aria-hidden className={cn("flex flex-col gap-3", pulse, className)} style={{ height }}>
      {legend && (
        <div className="flex flex-wrap gap-4">
          {[64, 72, 56, 80, 60].map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <span key={i} className={cn("h-3 rounded-full", ink)} style={{ width: w }} />
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1">{shape(kind, dims)}</div>
    </div>
  )
}

const clamp = (v: number | undefined, lo: number, hi: number, fallback: number) =>
  v === undefined ? fallback : Math.max(lo, Math.min(hi, v))

function shape(kind: ChartKind, dims: ChartShape): ReactNode {
  const bars = clamp(dims.cols, 4, 40, BARS.length)
  const hrows = clamp(dims.rows, 2, 14, 9)
  const hrow = clamp(dims.rows, 1, 40, 10)
  const hcol = clamp(dims.cols, 1, 60, 7)
  switch (kind) {
    case "bar":
      return (
        <Axes>
          <div className="flex h-full items-end gap-[3%] px-1">
            {Array.from({ length: bars }, (_, i) => BARS[i % BARS.length] as number).map((h, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
                key={i}
                className={cn("flex-1 rounded-t-xs", ink)}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </Axes>
      )
    case "hbar":
      return (
        <div className="flex h-full flex-col justify-around py-1">
          {Array.from({ length: hrows }, (_, i) => ROWS[i % ROWS.length] as number).map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <div key={i} className="flex items-center gap-3">
              <span className={cn("h-2.5 w-20 shrink-0 rounded-full", ink)} />
              <span className={cn("h-3.5 rounded-r-xs", ink)} style={{ width: `${w * 0.8}%` }} />
            </div>
          ))}
        </div>
      )
    case "line":
    case "area":
      return (
        <Axes>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="size-full" aria-hidden>
            {kind === "area" && (
              <path
                d="M0 30 L10 26 L20 28 L30 21 L40 23 L50 16 L60 19 L70 12 L80 15 L90 9 L100 11 L100 40 L0 40 Z"
                className="fill-foreground/[0.06]"
              />
            )}
            <path
              d="M0 30 L10 26 L20 28 L30 21 L40 23 L50 16 L60 19 L70 12 L80 15 L90 9 L100 11"
              className="fill-none stroke-foreground/[0.12]"
              strokeWidth="1.2"
              vectorEffect="non-scaling-stroke"
              style={{ strokeWidth: 2.5 }}
            />
          </svg>
        </Axes>
      )
    case "pie":
      return (
        <div className="grid h-full place-items-center">
          <svg viewBox="0 0 100 100" className="h-[85%] max-h-full" aria-hidden>
            <circle
              cx="50"
              cy="50"
              r="34"
              className="fill-none stroke-foreground/[0.07]"
              strokeWidth="18"
            />
          </svg>
        </div>
      )
    case "treemap":
      return (
        <div className="grid h-full grid-cols-6 grid-rows-4 gap-[3px]">
          <span className={cn("col-span-2 row-span-4 rounded-sm", ink)} />
          <span className={cn("col-span-2 row-span-2 rounded-sm", ink)} />
          <span className={cn("col-span-2 row-span-2 rounded-sm", ink)} />
          <span className={cn("col-span-1 row-span-2 rounded-sm", ink)} />
          <span className={cn("col-span-1 row-span-2 rounded-sm", ink)} />
          <span className={cn("col-span-2 row-span-1 rounded-sm", ink)} />
          <span className={cn("col-span-1 row-span-1 rounded-sm", ink)} />
          <span className={cn("col-span-1 row-span-1 rounded-sm", ink)} />
        </div>
      )
    case "heatmap":
      // The real grid: one skeleton row per category row, one cell per column.
      return (
        <div className="flex h-full gap-3">
          <div className="flex w-20 flex-col justify-around">
            {Array.from({ length: Math.min(hrow, 20) }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
              <span key={i} className={cn("h-2.5 rounded-full", ink)} />
            ))}
          </div>
          <div
            className="grid flex-1 gap-[3px]"
            style={{
              gridTemplateColumns: `repeat(${hcol}, 1fr)`,
              gridTemplateRows: `repeat(${hrow}, 1fr)`,
            }}
          >
            {Array.from({ length: hrow * hcol }, (_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
                key={i}
                className="rounded-sm bg-foreground/[0.07]"
                style={{ opacity: 0.45 + ((i * 37) % 11) / 20 }}
              />
            ))}
          </div>
        </div>
      )
    case "scatter":
      return (
        <Axes>
          {[
            [12, 78, 10],
            [24, 64, 14],
            [38, 52, 9],
            [46, 40, 18],
            [58, 44, 12],
            [66, 28, 22],
            [78, 22, 16],
            [88, 12, 26],
          ].map(([x, y, r], i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
              key={i}
              className={cn("absolute rounded-full", ink)}
              style={{ left: `${x}%`, top: `${y}%`, width: r, height: r }}
            />
          ))}
        </Axes>
      )
    case "strip":
      return (
        <div className="flex h-full flex-col justify-center gap-2 pl-16">
          {[0, 1].map((r) => (
            <div key={r} className="flex h-10 gap-[2px]">
              {Array.from({ length: 60 }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
                <span key={i} className={cn("flex-1 rounded-sm", ink)} />
              ))}
            </div>
          ))}
        </div>
      )
  }
}

/** A plot area with a value axis on the left and a baseline, like the real charts. */
function Axes({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full gap-2">
      <div className="flex w-10 flex-col justify-between pb-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-2 w-8 rounded-full", ink)} />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 border-b border-border">{children}</div>
        <div className="flex h-5 items-end justify-between">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={cn("h-2 w-12 rounded-full", ink)} />
          ))}
        </div>
      </div>
    </div>
  )
}

// --- page skeletons: each view's real layout, block for block -----------------------------

function Bar({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span className={cn("block rounded-md", ink, className)} style={style} />
}

/** A card with its title line (and controls, when the real one has them) over its body. */
function CardSkeleton({
  children,
  actions = 0,
  picker = false,
  className,
}: {
  children: ReactNode
  actions?: number
  /** The first control is a chart picker, which is wider and grows words in a wide card. */
  picker?: boolean
  className?: string
}) {
  return (
    <div
      data-slot="card"
      className={cn(
        "flex min-w-0 flex-col gap-(--head-gap) border-t border-border pt-(--section-pad)",
        className,
      )}
    >
      <div className="@container/card-header flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Bar className="my-1 h-5 w-44" />
        {(picker || actions > 0) && (
          <div className="flex flex-wrap gap-3">
            {picker && <Bar className="h-9 w-[188px] rounded-full @4xl/card-header:w-[391px]" />}
            {Array.from({ length: actions }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
              <Bar key={i} className="h-9 w-28 rounded-lg" />
            ))}
          </div>
        )}
      </div>
      <div>{children}</div>
    </div>
  )
}

function KpisSkeleton({ count }: { count: number }) {
  return (
    <div className={cn("kpis", count <= 4 ? "[--kpi:10rem]" : "[--kpi:10rem] sm:[--kpi:12rem]")}>
      <div>
        {Array.from({ length: count }, (_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            key={i}
            className="kpi"
          >
            <Bar className="my-1 h-3 w-24" />
            <Bar className="mt-2.5 h-7 w-28" />
            <Bar className="mt-3 mb-1 h-3 w-32" />
          </div>
        ))}
      </div>
    </div>
  )
}

function TableSkeleton({ rows, cols = 4 }: { rows: number; cols?: number }) {
  return (
    <div className="flex flex-col">
      <div className="flex h-10 items-center gap-6">
        {Array.from({ length: cols }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          <Bar key={i} className={cn("h-2.5", i === 0 ? "w-28" : "ml-auto w-14")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <div key={r} className="flex h-11 items-center gap-6 border-t border-border">
          {Array.from({ length: cols }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <Bar key={i} className={cn("h-3", i === 0 ? "w-32" : "ml-auto w-16")} />
          ))}
        </div>
      ))}
    </div>
  )
}

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          key={i}
          className="flex min-h-11 items-center gap-3 border-b border-border py-2 last:border-b-0"
        >
          <div className="flex flex-1 flex-col gap-1.5">
            <Bar className="h-3 w-36" />
            <Bar className="h-2.5 w-52" />
          </div>
          <Bar className="h-3 w-20" />
        </div>
      ))}
    </div>
  )
}

const chart = (kind: ChartKind, height: number, legend = false) => (
  <ChartSkeleton kind={kind} height={height} legend={legend} className="animate-none" />
)
const two = (a: ReactNode, b: ReactNode, wide = false) => (
  <div className={cn("view-pair", wide ? "xl:grid-cols-5" : "xl:grid-cols-2")}>
    {a}
    {b}
  </div>
)

/** Each view's blocks, in order and at their real sizes. */
const VIEW_SKELETON: Record<string, () => ReactNode> = {
  overview: () => (
    <>
      <KpisSkeleton count={5} />
      <CardSkeleton picker actions={1}>
        {chart("bar", 340, true)}
      </CardSkeleton>
      {two(
        <CardSkeleton className="xl:col-span-3">{chart("treemap", 410)}</CardSkeleton>,
        <CardSkeleton className="xl:col-span-2">
          <Bar className="mb-4 h-10 w-full rounded-lg" />
          <ListSkeleton rows={6} />
        </CardSkeleton>,
        true,
      )}
      <CardSkeleton>
        <TableSkeleton rows={6} cols={5} />
      </CardSkeleton>
    </>
  ),
  breakdown: () => (
    <>
      <CardSkeleton actions={3}>
        <TableSkeleton rows={6} cols={6} />
      </CardSkeleton>
      {two(
        <CardSkeleton>{chart("bar", 300, true)}</CardSkeleton>,
        <CardSkeleton>{chart("hbar", 300, true)}</CardSkeleton>,
      )}
    </>
  ),
  usage: () => (
    <>
      <KpisSkeleton count={4} />
      <CardSkeleton picker>{chart("area", 300, true)}</CardSkeleton>
      {two(
        <CardSkeleton picker>{chart("bar", 300, true)}</CardSkeleton>,
        <CardSkeleton>
          <TableSkeleton rows={7} cols={5} />
        </CardSkeleton>,
      )}
    </>
  ),
  drivers: () => (
    <>
      <CardSkeleton actions={1}>
        <Bar className="mb-7 mt-1 h-4 w-96 max-w-full" />
        {chart("bar", 320)}
      </CardSkeleton>
      <CardSkeleton>{chart("bar", 448)}</CardSkeleton>
      <CardSkeleton>
        <TableSkeleton rows={8} cols={8} />
      </CardSkeleton>
    </>
  ),
  patterns: () => (
    <>
      <KpisSkeleton count={4} />
      <CardSkeleton actions={3}>{chart("heatmap", 360)}</CardSkeleton>
      <CardSkeleton>{chart("bar", 240)}</CardSkeleton>
    </>
  ),
  channels: () => (
    <>
      {two(
        <CardSkeleton className="xl:col-span-3">{chart("heatmap", 520)}</CardSkeleton>,
        <CardSkeleton className="xl:col-span-2">
          <ListSkeleton rows={6} />
        </CardSkeleton>,
        true,
      )}
      {two(
        <CardSkeleton>{chart("bar", 300, true)}</CardSkeleton>,
        <CardSkeleton>{chart("scatter", 300)}</CardSkeleton>,
      )}
    </>
  ),
  budgets: () => (
    <>
      <div className="flex flex-col gap-(--section-pad)">
        <Bar className="h-9 w-44 rounded-lg" />
        <KpisSkeleton count={4} />
      </div>
      <CardSkeleton>{chart("hbar", 406, true)}</CardSkeleton>
      {two(
        <CardSkeleton>{chart("bar", 360, true)}</CardSkeleton>,
        <CardSkeleton>
          <TableSkeleton rows={8} cols={4} />
        </CardSkeleton>,
      )}
    </>
  ),
  waste: () => (
    <>
      <KpisSkeleton count={3} />
      {two(
        <CardSkeleton className="xl:col-span-3">{chart("bar", 300, true)}</CardSkeleton>,
        <CardSkeleton className="xl:col-span-2">{chart("hbar", 300)}</CardSkeleton>,
        true,
      )}
      {two(
        <CardSkeleton className="xl:col-span-3">
          <TableSkeleton rows={4} cols={5} />
        </CardSkeleton>,
        <CardSkeleton className="xl:col-span-2">
          <ListSkeleton rows={5} />
        </CardSkeleton>,
        true,
      )}
    </>
  ),
  attribution: () => (
    <>
      <KpisSkeleton count={3} />
      <CardSkeleton picker>{chart("bar", 300, true)}</CardSkeleton>
      {two(
        <CardSkeleton>
          <TableSkeleton rows={6} cols={3} />
        </CardSkeleton>,
        <CardSkeleton>
          <TableSkeleton rows={4} cols={4} />
        </CardSkeleton>,
      )}
    </>
  ),
  trust: () => (
    <>
      <KpisSkeleton count={4} />
      <CardSkeleton>{chart("strip", 156)}</CardSkeleton>
      {two(
        <CardSkeleton>
          <TableSkeleton rows={10} cols={4} />
        </CardSkeleton>,
        <CardSkeleton>
          <TableSkeleton rows={10} cols={5} />
        </CardSkeleton>,
      )}
    </>
  ),
  explore: () => (
    <CardSkeleton actions={3}>
      <TableSkeleton rows={12} cols={5} />
    </CardSkeleton>
  ),
  ask: () => (
    <div className="-mb-14 flex h-[calc(100dvh-9rem)] min-h-[32rem] flex-col">
      <div className="flex gap-2 border-b border-border pb-4">
        <Bar className="h-9 w-28 rounded-lg" />
        <Bar className="h-9 w-36 rounded-lg" />
        <Bar className="h-9 w-28 rounded-lg" />
      </div>
      <div className="flex-1" />
      <Bar className="mx-auto h-[98px] w-full max-w-3xl rounded-2xl" />
    </div>
  ),
}

/**
 * The page while gold loads: the shell (sidebar, title, toolbar) and the view's own blocks. The
 * title is real text, so it doesn't move when the page arrives.
 */
/** One view's own blocks, at their real sizes. */
const blocksOf = (view: string) => (
  <div className="view">
    {(VIEW_SKELETON[view] ?? (VIEW_SKELETON.overview as () => ReactNode))()}
  </div>
)

/** A view that is still loading, inside a dashboard that isn't. */
export function ViewSkeleton({ view }: { view: string }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className={pulse}>
      {blocksOf(view)}
    </div>
  )
}

export function PageSkeleton({ view, title }: { view: string; title: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className={cn("min-h-dvh lg:grid lg:grid-cols-[240px_1fr]", pulse)}
    >
      <aside className="hidden border-r border-border bg-sidebar lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center gap-2.5 px-7 pb-8 pt-8">
          <Bar className="size-7 rounded-full" />
          <Bar className="h-3.5 w-28" />
        </div>
        <div className="flex flex-col gap-6 px-7">
          {[24, 32, 28, 30, 22, 20, 30, 18, 26, 20, 26, 22].map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <Bar key={i} className="h-3" style={{ width: `${w * 4}px` }} />
          ))}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="page-x flex flex-wrap items-end justify-between gap-x-8 gap-y-3 pb-5 pt-6 lg:pt-8">
          <div className="flex items-center gap-3">
            <Bar className="size-5 lg:hidden" />
            <h1 className="text-display">{title}</h1>
          </div>
          {/* Two lines on a phone, where the real one wraps. */}
          <Bar className="h-8 w-56 sm:h-3 sm:w-72" />
        </header>
        {view !== "ask" && (
          <div className="border-b border-border">
            <div className="page-x py-3">
              <Bar className="h-[182px] rounded-2xl md:h-[66px] md:w-[45rem] xl:w-[49rem] md:max-w-full md:rounded-full" />
            </div>
          </div>
        )}
        <main className="page-x pb-20 pt-8">{blocksOf(view)}</main>
      </div>
    </div>
  )
}
