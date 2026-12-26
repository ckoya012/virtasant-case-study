/**
 * The dashboard's building blocks, on shadcn/ui (Radix primitives), styled after Apple's own apps:
 * grouped white surfaces on the system grey, hairline separators, type-led figures, one accent.
 * Views compose these and never raw colours: status comes from the --good / --warn / --bad tokens.
 */
import {
  ChartArea,
  ChartColumnStacked,
  ChartLine,
  ChartPie,
  ChevronRight,
  Info,
  type LucideIcon,
  Percent,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Badge as UiBadge } from "@/components/ui/badge";
import { CardContent, CardDescription, CardHeader, CardTitle, Card as UiCard } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Select as UiSelect,
} from "@/components/ui/select";
import { TableCell, TableHead } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CARD_INFO } from "@/lib/card-info";
import { CHART_KINDS, type ChartKind } from "@/lib/filters";
import { cn } from "@/lib/utils";

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const about = id ? CARD_INFO[id] : undefined;
  return (
    <UiCard
      role={title ? "region" : undefined}
      aria-labelledby={title ? id : undefined}
      // Visible overflow: chart tooltips render inside the chart and must not be clipped by the card.
      className={cn(
        "min-w-0 gap-4 overflow-visible rounded-xl border border-border/80 py-5 shadow-none ring-0 ring-transparent",
        className,
      )}
    >
      {(title || actions) && (
        // A wrapping row, not a two-column grid: the title keeps a readable width (at least
        // 16rem) and the controls drop below it when they don't fit beside it.
        <CardHeader className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5">
          {title && (
            <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
              <div className="flex items-center gap-1.5">
                <CardTitle id={id} className="text-[15px] font-semibold tracking-[-0.01em] text-balance">
                  {title}
                </CardTitle>
                {about && <AboutCard about={about} />}
              </div>
              {subtitle && <CardDescription className="text-[13px] leading-snug">{subtitle}</CardDescription>}
            </div>
          )}
          {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
        </CardHeader>
      )}
      <CardContent className="px-5">{children}</CardContent>
    </UiCard>
  );
}

/**
 * An info icon that explains something. A Popover, not a Tooltip: tooltips never open on a tap, so
 * on phones the explanation was unreachable. It opens on tap, click or Enter, and also on hover
 * with a mouse (pointerType "mouse" only, so a tap doesn't open and immediately close it). The
 * visible icon is 14px; its hit area is 44px (the ::after inset), without moving the layout.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const hover = (next: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") setOpen(next);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={hover(true)}
          onPointerLeave={hover(false)}
          className="relative grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground/80 outline-none after:absolute after:-inset-3 after:content-[''] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        collisionPadding={12}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
        className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-xl px-3.5 py-3 text-[12px] leading-relaxed"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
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
  );
}

type Tone = "neutral" | "good" | "warn" | "bad";
const DOT: Record<Tone, string> = { neutral: "", good: "bg-good", warn: "bg-warn", bad: "bg-bad" };

/**
 * A row of headline figures in one surface, split by hairlines (not a card per number). The cells
 * wrap and each row stretches to the full width, so an odd count never leaves a hole.
 */
export function KpiRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-wrap gap-px overflow-hidden rounded-xl border border-border/80 bg-border/80",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Kpi({
  label,
  value,
  delta,
  hint,
  tone = "neutral",
  goodWhenDown = false,
  info,
}: {
  label: string;
  value: string;
  delta?: number | null;
  hint?: ReactNode;
  tone?: Tone;
  goodWhenDown?: boolean;
  info?: string;
}) {
  const shown = delta !== null && delta !== undefined && Number.isFinite(delta) && Math.abs(delta) > 0.0005;
  const up = shown && (delta as number) > 0;
  const good = shown && (goodWhenDown ? !up : up);
  return (
    <div className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1 bg-card px-5 py-4">
      <div className="flex items-start gap-1.5 text-[13px] leading-snug text-muted-foreground">
        {/* A dot only when the figure needs attention: good is the normal state, not an exception. */}
        {(tone === "warn" || tone === "bad") && (
          <span aria-hidden className={cn("mt-[0.45em] size-1.5 shrink-0 rounded-full", DOT[tone])} />
        )}
        {/* Wraps rather than truncates: a label is the figure's meaning. */}
        <span className="min-w-0 text-balance">{label}</span>
        {info && (
          <InfoTip label={`About ${label}`}>
            <p>{info}</p>
          </InfoTip>
        )}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-figure">{value}</span>
        {shown && (
          <span className={cn("text-[13px] font-medium tabular-nums", good ? "text-good" : "text-bad")}>
            <span aria-hidden>{up ? "↑" : "↓"}</span> {Math.abs((delta as number) * 100).toFixed(1)}%
            <span className="sr-only">{up ? " increase" : " decrease"}</span>
          </span>
        )}
      </div>
      {hint && <div className="text-[12px] leading-snug text-muted-foreground">{hint}</div>}
    </div>
  );
}

const BADGE_TONE = {
  neutral: "bg-muted text-foreground",
  good: "bg-good-bg text-good",
  warn: "bg-warn-bg text-warn",
  bad: "bg-bad-bg text-bad",
  info: "bg-muted text-foreground",
} as const;

/** A capsule label; status tones are a pale tint with dark text of the same hue. */
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: keyof typeof BADGE_TONE;
}) {
  return (
    <UiBadge
      variant="outline"
      className={cn(
        "h-5 gap-1 rounded-full border-0 px-2 text-[11px] font-medium tabular-nums",
        BADGE_TONE[tone],
      )}
    >
      {children}
    </UiBadge>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-32 place-items-center rounded-lg border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">
      {children}
    </div>
  );
}

/** The iOS segmented control: a grey track with a raised white thumb (Radix toggle group, arrow keys). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className="h-8 gap-0 rounded-lg bg-[rgb(118_118_128/0.12)] p-0.5"
    >
      {(Object.entries(options) as [T, string][]).map(([k, name]) => (
        <ToggleGroupItem
          key={k}
          value={k}
          className="h-7 rounded-[7px] border-0 px-3 text-[13px] font-normal text-foreground hover:bg-transparent data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.04)]"
        >
          {name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** A labelled pop-up button (Radix select). */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[13px] text-muted-foreground">
        {label}
      </label>
      <UiSelect value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger
          id={id}
          size="sm"
          className="h-8 min-w-28 rounded-lg border-input bg-card text-[13px] shadow-[0_0.5px_1px_rgb(0_0_0/0.06)]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          {(Object.entries(options) as [T, string][]).map(([k, n]) => (
            <SelectItem key={k} value={k} className="rounded-md text-[13px]">
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </UiSelect>
    </div>
  );
}

export function Th({ children, right = false }: { children: ReactNode; right?: boolean }) {
  return (
    <TableHead
      scope="col"
      className={cn(
        "h-9 bg-card pl-4 text-[12px] font-normal text-muted-foreground first:pl-0",
        right ? "text-right" : "whitespace-normal text-left",
      )}
    >
      {children}
    </TableHead>
  );
}

/**
 * A table row that opens something (usually: filter the dashboard to it). The whole row is the
 * mouse target, with a hover tint and a trailing chevron; the chevron is a real button, so the
 * row is reachable by keyboard and named for screen readers. Tables with these rows end their
 * header with <ThAction />.
 */
export function ClickRow({
  onSelect,
  label,
  children,
}: {
  onSelect: () => void;
  /** What selecting does, e.g. "Filter to care-bot". */
  label: string;
  children: ReactNode;
}) {
  return (
    <tr onClick={onSelect} className="group/row cursor-pointer hover:bg-black/[0.03]">
      {children}
      <td className="w-8 border-b border-border/60 py-2 pl-2 text-right">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          aria-label={label}
          className="inline-grid size-6 place-items-center rounded-md text-muted-foreground/60 outline-none group-hover/row:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </td>
    </tr>
  );
}

/** The empty header cell above ClickRow's chevrons. */
export function ThAction() {
  return (
    // relative: the sr-only label is absolutely positioned and must stay inside the table's
    // scroll box, or it widens the page.
    <th scope="col" className="relative w-8">
      <span className="sr-only">Open</span>
    </th>
  );
}

export function Td({
  children,
  right = false,
  strong = false,
}: {
  children: ReactNode;
  right?: boolean;
  strong?: boolean;
}) {
  return (
    <TableCell
      className={cn(
        "border-border/60 py-2 pl-4 text-[13px] first:pl-0",
        // Cells hold names and numbers (a team env, a model, a dollar amount): one line each, never
        // broken at a hyphen. The table scrolls sideways when the card is narrower than its columns.
        "whitespace-nowrap",
        right && "text-right tabular-nums",
        strong ? "font-medium text-foreground" : "text-foreground/85",
      )}
    >
      {children}
    </TableCell>
  );
}

/** A table that scrolls sideways inside its card instead of widening the page on small screens. */
export function DataTable({ children }: { children: ReactNode }) {
  return (
    <div
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
      tabIndex={0}
      className="overflow-x-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full text-sm">{children}</table>
    </div>
  );
}

const CHART_ICON: Record<ChartKind, LucideIcon> = {
  bar: ChartColumnStacked,
  line: ChartLine,
  area: ChartArea,
  share: Percent,
  pie: ChartPie,
};

/** Icon-only segmented control for how a time series is drawn (each item labelled and tipped). */
export function ChartPicker({
  value,
  onChange,
  kinds = Object.keys(CHART_KINDS) as ChartKind[],
}: {
  value: ChartKind;
  onChange: (v: ChartKind) => void;
  kinds?: ChartKind[];
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as ChartKind)}
      aria-label="Chart type"
      className="h-8 gap-0 rounded-lg bg-[rgb(118_118_128/0.12)] p-0.5"
    >
      {kinds.map((k) => {
        const Icon = CHART_ICON[k];
        return (
          <Tooltip key={k}>
            <TooltipTrigger asChild>
              <ToggleGroupItem
                value={k}
                aria-label={CHART_KINDS[k]}
                className="h-7 w-8 rounded-[7px] border-0 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.04)]"
              >
                <Icon className="size-4" aria-hidden />
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent>{CHART_KINDS[k]}</TooltipContent>
          </Tooltip>
        );
      })}
    </ToggleGroup>
  );
}
