/**
 * The dashboard's building blocks, on shadcn/ui (Radix primitives). Views compose these, never
 * raw colours: status tones come from the --good / --warn / --bad tokens in globals.css.
 */
import { Info } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Badge as UiBadge } from "@/components/ui/badge";
import {
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Card as UiCard,
} from "@/components/ui/card";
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
  return (
    <UiCard
      role={title ? "region" : undefined}
      aria-labelledby={title ? id : undefined}
      // Visible overflow: chart tooltips render inside the chart and must not be clipped by the card.
      className={cn("min-w-0 gap-3 overflow-visible rounded-md py-4 shadow-none", className)}
    >
      {(title || actions) && (
        <CardHeader className="px-4">
          {title && (
            <CardTitle id={id} className="text-sm font-semibold">
              {title}
            </CardTitle>
          )}
          {subtitle && <CardDescription className="text-xs">{subtitle}</CardDescription>}
          {actions && <CardAction className="flex flex-wrap items-center gap-3">{actions}</CardAction>}
        </CardHeader>
      )}
      <CardContent className="px-4">{children}</CardContent>
    </UiCard>
  );
}

type Tone = "neutral" | "good" | "warn" | "bad";
const TONE_EDGE: Record<Tone, string> = {
  neutral: "border-l-border",
  good: "border-l-good",
  warn: "border-l-warn",
  bad: "border-l-bad",
};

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
    <UiCard
      className={cn("gap-1 overflow-visible rounded-md border-l-4 px-4 py-4 shadow-none", TONE_EDGE[tone])}
    >
      <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {label}
        {info && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="rounded-sm text-muted-foreground hover:text-foreground"
                aria-label={info}
              >
                <Info className="size-3.5" aria-hidden />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{info}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
        {shown && (
          <Badge tone={good ? "good" : "bad"}>
            <span aria-hidden>{up ? "▲" : "▼"}</span> {Math.abs((delta as number) * 100).toFixed(1)}%
            <span className="sr-only">{up ? " increase" : " decrease"}</span>
          </Badge>
        )}
      </div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </UiCard>
  );
}

const BADGE_TONE = {
  neutral: "border-border bg-muted text-foreground",
  good: "border-good/25 bg-good-bg text-good",
  warn: "border-warn/25 bg-warn-bg text-warn",
  bad: "border-bad/25 bg-bad-bg text-bad",
  info: "border-border bg-info-bg text-info",
} as const;

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: keyof typeof BADGE_TONE;
}) {
  return (
    <UiBadge variant="outline" className={cn("gap-1 rounded-sm font-medium tabular-nums", BADGE_TONE[tone])}>
      {children}
    </UiBadge>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-32 place-items-center rounded-md border border-dashed bg-muted/40 p-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** A single-choice toggle group (Radix): arrow keys move between options. */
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
      variant="outline"
      size="sm"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className="bg-card"
    >
      {(Object.entries(options) as [T, string][]).map(([k, name]) => (
        <ToggleGroupItem
          key={k}
          value={k}
          className="px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
        >
          {name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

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
    <div className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <UiSelect value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} size="sm" className="h-8 min-w-28 bg-card text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.entries(options) as [T, string][]).map(([k, n]) => (
            <SelectItem key={k} value={k} className="text-xs">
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
        "h-9 bg-card pl-4 text-xs text-muted-foreground first:pl-0",
        right ? "text-right" : "whitespace-normal text-left",
      )}
    >
      {children}
    </TableHead>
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
        "py-1.5 pl-4 first:pl-0",
        // Numbers stay on one line; text wraps so narrow screens don't overflow.
        right ? "text-right tabular-nums" : "whitespace-normal",
        strong ? "font-medium text-foreground" : "text-foreground/80",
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
