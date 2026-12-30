import { ArrowDown, ArrowRight, type LucideIcon } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import type { LogoName } from "@/components/logo"
import { Tap } from "@/components/section"
import icons from "@/data/icons.json"
import { cn } from "@/lib/utils"

export const INK = "#222222"
export const STONE = "#d6cfc6"
export const SAND = "#f4f1ec"
export const RED = "#e50010"

/* --- Drawing: small SVG scenes with their labels inside, so a picture explains itself. --- */

export function Fig({
  w = 400,
  h = 150,
  says,
  children,
}: {
  w?: number
  h?: number
  says: string
  children: ReactNode
}) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="block w-full" role="img" aria-label={says}>
      {children}
    </svg>
  )
}

export function Txt({
  x,
  y,
  size = 17,
  bold,
  fill = INK,
  anchor = "start",
  children,
}: {
  x: number
  y: number
  size?: number
  bold?: boolean
  fill?: string
  anchor?: "start" | "middle" | "end"
  children: ReactNode
}) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={bold ? 650 : 400} fill={fill} textAnchor={anchor}>
      {children}
    </text>
  )
}

type Kind = "ink" | "stone" | "sand" | "new" | "bad"
const LOOK: Record<Kind, { fill: string; text: string; stroke?: string }> = {
  ink: { fill: INK, text: "#fff" },
  stone: { fill: STONE, text: INK },
  sand: { fill: SAND, text: INK },
  new: { fill: "#fff", text: INK, stroke: INK },
  bad: { fill: "#fff", text: RED, stroke: RED },
}

/** A box with its label in the middle. `new` and `bad` have a dashed edge: something added, something missing. */
export function Block({
  x,
  y,
  w,
  h,
  kind = "ink",
  size = 17,
  left,
  children,
}: {
  x: number
  y: number
  w: number
  h: number
  kind?: Kind
  size?: number
  left?: boolean
  children?: string | string[]
}) {
  const look = LOOK[kind]
  const lines = children === undefined ? [] : [children].flat()
  const edge = look.stroke ? 1.25 : 0
  const step = size * 1.2
  return (
    <g>
      <rect
        x={x + edge}
        y={y + edge}
        width={w - edge * 2}
        height={h - edge * 2}
        fill={look.fill}
        stroke={look.stroke}
        strokeWidth={edge * 2}
        strokeDasharray={look.stroke && "6 5"}
      />
      {lines.map((line, i) => (
        <Txt
          key={line}
          x={left ? x + 12 : x + w / 2}
          y={y + h / 2 + size * 0.35 + (i - (lines.length - 1) / 2) * step}
          size={size}
          bold={kind !== "stone" && kind !== "sand"}
          fill={look.text}
          anchor={left ? "start" : "middle"}
        >
          {line}
        </Txt>
      ))}
    </g>
  )
}

export function Mark({ name, x, y, size }: { name: LogoName; x: number; y: number; size: number }) {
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

/** A Lucide icon placed in a scene. */
export function Sign({
  icon: Icon,
  x,
  y,
  size,
  color = INK,
}: {
  icon: LucideIcon
  x: number
  y: number
  size: number
  color?: string
}) {
  return <Icon x={x} y={y} width={size} height={size} color={color} aria-hidden />
}

/** A straight arrow. */
export function Go({
  x1,
  y1,
  x2,
  y2,
  color = INK,
}: {
  x1: number
  y1: number
  x2: number
  y2: number
  color?: string
}) {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const wing = (turn: number) => `${x2 - 9 * Math.cos(a + turn)},${y2 - 9 * Math.sin(a + turn)}`
  return (
    <path
      d={`M${x1},${y1} L${x2},${y2} M${wing(0.6)} L${x2},${y2} L${wing(-0.6)}`}
      stroke={color}
      strokeWidth={2.5}
      fill="none"
    />
  )
}

/** Squares in rows, for things there are many of. */
export function Cells({
  n,
  cols,
  x,
  y,
  size,
  gap = 2,
  fill,
}: {
  n: number
  cols: number
  x: number
  y: number
  size: number
  gap?: number
  fill: (i: number) => string
}) {
  return Array.from({ length: n }, (_, i) => (
    <rect
      key={i}
      x={x + (i % cols) * (size + gap)}
      y={y + Math.floor(i / cols) * (size + gap)}
      width={size}
      height={size}
      fill={fill(i)}
    />
  ))
}

/** One bar for each step in time. */
export function Bars({
  heights,
  x,
  base,
  w,
  gap = 5,
  fill,
}: {
  heights: number[]
  x: number
  base: number
  w: number
  gap?: number
  fill: (i: number) => string
}) {
  return heights.map((h, i) => (
    <rect key={i} x={x + i * (w + gap)} y={base - h} width={w} height={h} fill={fill(i)} />
  ))
}

/* --- Reading more: the title opens the detail under its picture. --- */

export function Explain({
  title,
  lead,
  more,
  extra,
  children,
  className,
}: {
  title: ReactNode
  lead?: string
  more: string[]
  extra?: ReactNode
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className={className}>
      <h4>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="group flex items-center gap-3 text-left"
        >
          <span className="display h4 group-hover:text-hm-red">{title}</span>
          <Tap open={open} />
        </button>
      </h4>
      {lead && <p className="mt-2 leading-snug">{lead}</p>}
      <div
        id={id}
        hidden={!open}
        className="mt-4 max-w-2xl space-y-2 border-l-4 border-hm-red pl-4"
      >
        {more.map((m) => (
          <p key={m} className="leading-snug">
            {m}
          </p>
        ))}
        {extra}
      </div>
      {children}
    </div>
  )
}

/** A short chain of steps in words, for a side case inside the detail. */
export function Chain({ title, steps, note }: { title: string; steps: string[]; note: string }) {
  return (
    <div className="pt-4">
      <p className="font-semibold leading-snug">{title}</p>
      <ol className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-stretch">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-col gap-2 sm:flex-1 sm:flex-row sm:items-center">
            {i > 0 && (
              <>
                <ArrowRight className="size-5 shrink-0 max-sm:hidden" aria-hidden />
                <ArrowDown className="size-5 shrink-0 sm:hidden" aria-hidden />
              </>
            )}
            <span className="flex h-full flex-1 items-center bg-hm-ink px-3 py-2.5 text-sm font-semibold leading-tight text-white">
              {s}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 leading-snug">{note}</p>
    </div>
  )
}

export interface Frame {
  picture: ReactNode
  says: string
}

/** A story in three frames, read left to right. */
export function Story({
  title,
  more,
  extra,
  heads,
  frames,
}: {
  title: string
  more: string[]
  extra?: ReactNode
  heads: string[]
  frames: Frame[]
}) {
  return (
    <Explain title={title} more={more} extra={extra}>
      <ol className="mt-5 grid gap-y-4 lg:grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)]">
        {frames.map((f, i) => (
          <li key={f.says} className="contents">
            {i > 0 && (
              <span className="flex items-center justify-start lg:justify-center" aria-hidden>
                <ArrowRight className="size-7 max-lg:hidden" />
                <ArrowDown className="size-7 lg:hidden" />
              </span>
            )}
            <div className="max-w-md lg:max-w-none">
              <p className="mb-3 text-sm text-hm-grey">{heads[i]}</p>
              {f.picture}
              <p className="mt-3 text-pretty font-semibold leading-snug">{f.says}</p>
            </div>
          </li>
        ))}
      </ol>
    </Explain>
  )
}

export function Stories({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("space-y-14 md:space-y-16", className)}>{children}</div>
}
