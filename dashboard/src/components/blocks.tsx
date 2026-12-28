/**
 * The dashboard's building blocks, on shadcn/ui (Radix primitives): open sections on white paper,
 * parted by hairlines and space instead of boxes, with type-led figures and one red accent.
 * Views compose these and never raw colours: status comes from the --good / --warn / --bad tokens.
 */
import {
  ArrowDown,
  ArrowUp,
  ChartArea,
  ChartColumnStacked,
  ChartLine,
  ChartPie,
  ChevronRight,
  Info,
  type LucideIcon,
  Percent,
} from "lucide-react"
import { Children, type ReactNode, useId, useState } from "react"
import { Badge as UiBadge } from "@/components/ui/badge"
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Card as UiCard,
} from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Select as UiSelect,
} from "@/components/ui/select"
import { TableCell, TableHead } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { logoFor } from "@/lib/brands"
import { CARD_INFO } from "@/lib/card-info"
import { CHART_KINDS, CHART_WORD, type ChartKind } from "@/lib/filters"
import { cn } from "@/lib/utils"

/** A titled section of a view. It draws no box: the page is the surface, a hairline starts the section. */
export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  const about = id ? CARD_INFO[id] : undefined
  return (
    <UiCard
      role={title ? "region" : undefined}
      aria-labelledby={title ? id : undefined}
      // Visible overflow: chart tooltips render inside the chart and must not be clipped by the card.
      className={cn(
        "min-w-0 gap-(--head-gap) overflow-visible rounded-none border-t border-border bg-transparent pt-(--section-pad) pb-0 shadow-none ring-0",
        className,
      )}
    >
      {(title || actions) && (
        // A wrapping row, not a two-column grid: the title keeps a readable width (at least
        // 14rem) and the controls drop below it when they don't fit beside it.
        <CardHeader className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-none px-0">
          {title && (
            <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
              {/* As tall as the controls beside it, so the two share a centre line. */}
              <div className={cn("flex items-center gap-1.5", actions && "sm:min-h-9")}>
                <CardTitle id={id} className="text-section text-balance">
                  {title}
                </CardTitle>
                {about && <AboutCard about={about} />}
              </div>
              {subtitle && (
                <CardDescription className="text-[14px] leading-snug">{subtitle}</CardDescription>
              )}
            </div>
          )}
          {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
        </CardHeader>
      )}
      <CardContent className="min-w-0 px-0">{children}</CardContent>
    </UiCard>
  )
}

/**
 * An info icon that explains something. A Popover, not a Tooltip: tooltips never open on a tap, so
 * on phones the explanation was unreachable. It opens on tap, click or Enter, and also on hover
 * with a mouse (pointerType "mouse" only, so a tap doesn't open and immediately close it). The
 * visible icon is 16px; its hit area is 44px (the ::after inset), without moving the layout.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const hover = (next: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") setOpen(next)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={hover(true)}
          onPointerLeave={hover(false)}
          className="relative grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground outline-none after:absolute after:-inset-3 after:content-[''] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        collisionPadding={12}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
        className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-xl px-4 py-3.5 text-[13px] leading-relaxed"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** The info icon beside a card's title: what the chart shows and how to read it. */
function AboutCard({ about }: { about: { what: string; read: string } }) {
  return (
    <InfoTip label="About this chart">
      <p>
        <span className="font-semibold">What it shows. </span>
        {about.what}
      </p>
      <p className="text-muted-foreground">
        <span className="font-semibold text-foreground">How to read it. </span>
        {about.read}
      </p>
    </InfoTip>
  )
}

type Tone = "neutral" | "good" | "warn" | "bad"
const DOT: Record<Tone, string> = {
  neutral: "",
  good: "bg-good",
  warn: "bg-chart-3",
  bad: "bg-brand",
}

/** A row of headline figures, set straight on the page (.kpis in globals.css). */
export function KpiRow({ children }: { children: ReactNode }) {
  // Up to four figures share a tablet's width; five need wider cells, or the last would sit alone.
  const few = Children.toArray(children).length <= 4
  return (
    <div className={cn("kpis", few ? "[--kpi:10rem]" : "[--kpi:10rem] sm:[--kpi:12rem]")}>
      <div>{children}</div>
    </div>
  )
}

export function Kpi({
  label,
  value,
  delta,
  hint,
  tone = "neutral",
  goodWhenDown,
  info,
}: {
  label: string
  value: string
  delta?: number | null
  hint?: ReactNode
  tone?: Tone
  /** Set when a rise is bad (true) or good (false); left out, a change is only a change, in plain ink. */
  goodWhenDown?: boolean
  info?: string
}) {
  const shown =
    delta !== null && delta !== undefined && Number.isFinite(delta) && Math.abs(delta) > 0.0005
  const up = shown && (delta as number) > 0
  const Arrow = up ? ArrowUp : ArrowDown
  const judged =
    goodWhenDown === undefined ? "text-foreground" : up === goodWhenDown ? "text-bad" : "text-good"
  return (
    <div className="kpi">
      <div className="flex items-start gap-1.5 text-[14px] leading-5 text-muted-foreground">
        {/* A dot only when the figure needs attention: good is the normal state, not an exception. */}
        {(tone === "warn" || tone === "bad") && (
          <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[tone])} />
        )}
        {/* Wraps rather than truncates: a label is the figure's meaning. */}
        <span className="min-w-0 text-balance">{label}</span>
        {info && (
          <InfoTip label={`About ${label}`}>
            <p>{info}</p>
          </InfoTip>
        )}
      </div>
      <div className="mt-1.5 text-figure">{value}</div>
      {(shown || hint) && (
        <div className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
          {shown && (
            <span className={cn("mr-1.5 font-semibold tabular-nums", judged)}>
              {/* Drawn a little left, so the arrow and not its box starts at the figure's edge. */}
              <Arrow
                className="mr-0.5 -ml-0.5 inline size-4 align-[-0.2em]"
                strokeWidth={2.5}
                aria-hidden
              />
              {Math.abs((delta as number) * 100).toFixed(1)}%
              <span className="sr-only">{up ? " increase" : " decrease"}</span>
            </span>
          )}
          {hint}
        </div>
      )}
    </div>
  )
}

const BADGE_TONE = {
  neutral: "bg-muted text-foreground",
  good: "bg-good-bg text-good",
  warn: "bg-warn-bg text-warn",
  bad: "bg-bad-bg text-bad",
  info: "bg-muted text-foreground",
} as const

/** A capsule label; status tones are a pale tint with dark text of the same hue. */
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode
  tone?: keyof typeof BADGE_TONE
}) {
  return (
    <UiBadge
      variant="outline"
      className={cn(
        "h-5 gap-1 rounded-full border-0 px-2 text-[12px] font-medium tabular-nums",
        BADGE_TONE[tone],
      )}
    >
      {children}
    </UiBadge>
  )
}

/** A provider, vendor or harness mark, sized to 14px text. Decorative: the name sits beside it. */
export function Logo({
  src,
  label = "",
  size = 16,
}: {
  src: string
  label?: string
  size?: number
}) {
  return (
    // oxlint-disable-next-line nextjs/no-img-element -- a small static SVG; next/image adds nothing here
    <img
      src={src}
      alt={label}
      width={size}
      height={size}
      className="inline-block shrink-0 rounded-xs align-[-0.15em]"
      style={{ width: size, height: size }}
    />
  )
}

/**
 * A channel's or model vendor's name with its logo before it (OpenAI, AWS Bedrock, …). `name` is
 * the id or the display label; `children` overrides the text. Anything without a logo is plain text.
 */
export function Brand({
  name,
  children,
  size = 14,
  src = logoFor(name),
}: {
  name: string
  children?: ReactNode
  size?: number
  /** A logo found another way (a collector feed's provider). */
  src?: string
}) {
  if (!src) return <>{children ?? name}</>
  return (
    <span className="inline-flex items-center gap-1.5 align-bottom">
      <Logo src={src} size={size} />
      <span className="min-w-0">{children ?? name}</span>
    </span>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    // Under a table's header row it stands clear of the rule.
    <div className="grid min-h-32 place-items-center rounded-lg bg-subtle p-6 text-center text-[14px] text-muted-foreground not-first:mt-4">
      {children}
    </div>
  )
}

/** What a chart's marks mean, drawn like the legends ECharts draws: the mark, then its name. */
export function Key({
  items,
  className,
}: {
  items: { mark: ReactNode; name: string }[]
  className?: string
}) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4.5 gap-y-1.5 text-[13px]", className)}>
      {items.map(({ mark, name }) => (
        <li key={name} className="flex items-center gap-1.25">
          {mark}
          {name}
        </li>
      ))}
    </ul>
  )
}

/** The square that stands for a colour, in a key or beside a name. */
export function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-xs" style={{ background: color }} />
}

/**
 * A capsule of choices with the current one in ink (Radix toggle group, arrow keys). The current item
 * is matched by aria-checked as well as data-state: a tooltip around an item writes its own data-state.
 */
const SEGMENTS = "h-9 gap-0 rounded-full border border-input p-[3px]"
const SEGMENT =
  "h-7 rounded-full border-0 text-[13px] text-muted-foreground hover:bg-transparent hover:text-foreground aria-checked:bg-foreground aria-checked:text-background aria-checked:hover:bg-foreground aria-checked:hover:text-background data-[state=on]:bg-foreground"

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Record<T, string>
  onChange: (v: T) => void
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className={SEGMENTS}
    >
      {(Object.entries(options) as [T, string][]).map(([k, name]) => (
        <ToggleGroupItem key={k} value={k} className={cn(SEGMENT, "px-3.5 font-medium")}>
          {name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** A labelled pop-up button (Radix select). */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Record<T, string>
  onChange: (v: T) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[14px] text-muted-foreground">
        {label}
      </label>
      <UiSelect value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger
          id={id}
          size="sm"
          className="min-w-28 bg-card pl-3 text-[14px] font-medium hover:border-foreground data-[size=sm]:h-9 data-[size=sm]:rounded-lg"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-xl p-1">
          {(Object.entries(options) as [T, string][]).map(([k, n]) => (
            <SelectItem key={k} value={k} className="rounded-md py-1.5 pl-2.5 text-[14px]">
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </UiSelect>
    </div>
  )
}

export function Th({
  children,
  right = false,
  inset = false,
}: {
  children: ReactNode
  right?: boolean
  /** Over a BarCell column: starts where its names start, inside the bar. */
  inset?: boolean
}) {
  return (
    <TableHead
      scope="col"
      className={cn(
        "h-10 border-b border-border bg-card px-0 pl-5 text-[13px] font-medium text-muted-foreground first:pl-0",
        right ? "text-right" : "whitespace-normal text-left",
        inset && "first:pl-2.5",
      )}
    >
      {children}
    </TableHead>
  )
}

/** A row under the pointer: a tint that runs into the gutters on both sides. */
const ROW_HOVER = "hover:bg-subtle hover:shadow-[-12px_0_0_var(--subtle),12px_0_0_var(--subtle)]"

/**
 * A list row that opens something: ClickRow for a list. The same height, rule, tint and chevron, so a
 * row that can be clicked looks like one wherever it is. Goes straight inside a <ul>.
 */
export function RowButton({
  onSelect,
  pressed,
  children,
}: {
  onSelect: () => void
  /** Set when the row is a filter that can be on. */
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <li className="flex min-h-11 border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={pressed}
        className="group/row -mx-3 flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left text-[14px] outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {children}
        {/* The same 24px box as ClickRow's chevron, so lists and tables share their right edge. */}
        <span className="-ml-1 grid size-6 shrink-0 place-items-center text-muted-foreground group-hover/row:text-foreground">
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </button>
    </li>
  )
}

/**
 * A table row that opens something (usually: filter the dashboard to it). The whole row is the
 * mouse target, with a hover tint that runs into the gutters and a trailing chevron; the chevron is a real button, so the
 * row is reachable by keyboard and named for screen readers. Tables with these rows end their
 * header with <ThAction />.
 */
export function ClickRow({
  onSelect,
  label,
  children,
}: {
  onSelect: () => void
  /** What selecting does, e.g. "Filter to care-bot". */
  label: string
  children: ReactNode
}) {
  return (
    <tr onClick={onSelect} className={cn("group/row cursor-pointer", ROW_HOVER)}>
      {children}
      <td className="w-8 border-b border-border py-2 pl-2 text-right">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSelect()
          }}
          aria-label={label}
          className="inline-grid size-6 place-items-center rounded-md align-middle text-muted-foreground outline-none group-hover/row:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </td>
    </tr>
  )
}

/** The empty header cell above ClickRow's chevrons. */
export function ThAction() {
  return (
    // relative: the sr-only label is absolutely positioned and must stay inside the table's
    // scroll box, or it widens the page.
    <th scope="col" className="relative w-8 border-b border-border">
      <span className="sr-only">Open</span>
    </th>
  )
}

export function Td({
  children,
  right = false,
  strong = false,
}: {
  children: ReactNode
  right?: boolean
  strong?: boolean
}) {
  return (
    <TableCell
      className={cn(
        "h-11 border-b border-border px-0 py-2 pl-5 text-[14px] first:pl-0",
        // Cells hold names and numbers (a team env, a model, a dollar amount): one line each, never
        // broken at a hyphen. The table scrolls sideways when the card is narrower than its columns.
        "whitespace-nowrap",
        right && "text-right tabular-nums",
        strong ? "font-semibold" : "font-normal",
      )}
    >
      {children}
    </TableCell>
  )
}

/**
 * A table that scrolls inside its section instead of widening the page on small screens. Give it a
 * max height to scroll down as well: its header row then stays in view.
 */
export function DataTable({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be keyboard-focusable (WCAG 2.1.1)
      tabIndex={0}
      className={cn(
        "scroll-cue -mx-3 overflow-auto rounded-md px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {/* Separate borders, not collapsed: a sticky header leaves collapsed ones behind as it scrolls. */}
      <table className="w-full border-separate border-spacing-0 [&_tbody>tr:last-child>td]:border-b-0 [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10">
        {children}
      </table>
    </div>
  )
}

/** A table row's name over a bar of its size, for tables that rank. `share` is 0 to 1 of the largest. */
export function BarCell({ children, share }: { children: ReactNode; share: number }) {
  return (
    <td className="relative h-11 min-w-44 border-b border-border py-2 pr-4 text-[14px] font-semibold whitespace-nowrap">
      <span
        aria-hidden
        className="absolute inset-y-1.5 left-0 rounded-sm bg-secondary group-hover/row:bg-border"
        style={{ width: `${Math.max(0, share) * 100}%` }}
      />
      <span className="relative pl-2.5">{children}</span>
    </td>
  )
}

const CHART_ICON: Record<ChartKind, LucideIcon> = {
  bar: ChartColumnStacked,
  line: ChartLine,
  area: ChartArea,
  share: Percent,
  pie: ChartPie,
}

/** How a time series is drawn: icon and word, or the icon alone in a narrow card. The full name is on hover. */
export function ChartPicker({
  value,
  onChange,
  kinds = Object.keys(CHART_KINDS) as ChartKind[],
}: {
  value: ChartKind
  onChange: (v: ChartKind) => void
  kinds?: ChartKind[]
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as ChartKind)}
      aria-label="Chart type"
      className={SEGMENTS}
    >
      {kinds.map((k) => {
        const Icon = CHART_ICON[k]
        return (
          <Tooltip key={k}>
            <TooltipTrigger asChild>
              <ToggleGroupItem
                value={k}
                aria-label={CHART_KINDS[k]}
                className={cn(
                  SEGMENT,
                  "w-9 gap-1.5 px-0 @4xl/card-header:w-auto @4xl/card-header:px-3",
                )}
              >
                <Icon className="size-4" aria-hidden />
                <span className="hidden font-medium @4xl/card-header:inline">{CHART_WORD[k]}</span>
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent>{CHART_KINDS[k]}</TooltipContent>
          </Tooltip>
        )
      })}
    </ToggleGroup>
  )
}
