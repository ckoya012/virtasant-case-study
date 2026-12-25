import { Info } from "lucide-react";
import type { ReactNode } from "react";

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = "",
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
    <section
      aria-labelledby={id}
      className={`min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}
    >
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 id={id} className="text-sm font-semibold text-slate-900">
                {title}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

type Tone = "neutral" | "good" | "warn" | "bad";
const TONE_RING: Record<Tone, string> = {
  neutral: "",
  good: "border-l-emerald-600",
  warn: "border-l-amber-500",
  bad: "border-l-rose-600",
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
    <div
      className={`rounded-xl border border-slate-200 border-l-4 bg-white p-4 shadow-sm ${TONE_RING[tone] || "border-l-slate-200"}`}
    >
      <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
        {label}
        {info && (
          <span title={info} className="text-slate-400">
            <Info className="size-3.5" aria-label={info} />
          </span>
        )}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</span>
        {shown && (
          <span
            className={`rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ${good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
          >
            <span aria-hidden>{up ? "▲" : "▼"}</span> {Math.abs((delta as number) * 100).toFixed(1)}%
            <span className="sr-only">{up ? " increase" : " decrease"}</span>
          </span>
        )}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone | "info" }) {
  const tones = {
    neutral: "bg-slate-100 text-slate-700 ring-slate-200",
    good: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    warn: "bg-amber-50 text-amber-800 ring-amber-200",
    bad: "bg-rose-50 text-rose-800 ring-rose-200",
    info: "bg-sky-50 text-sky-800 ring-sky-200",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-32 place-items-center rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-500">
      {children}
    </div>
  );
}

/** A labelled radio group rendered as a segmented control (keyboard: Tab to it, arrows via native radios). */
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
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">{label}</legend>
      <div className="flex rounded-lg bg-slate-100 p-0.5">
        {(Object.entries(options) as [T, string][]).map(([k, name]) => (
          <label
            key={k}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors focus-within:ring-2 focus-within:ring-sky-500 ${value === k ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
          >
            <input
              type="radio"
              className="sr-only"
              name={label}
              value={k}
              checked={value === k}
              onChange={() => onChange(k)}
            />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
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
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-600">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
      >
        {(Object.entries(options) as [T, string][]).map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Th({ children, right = false }: { children: ReactNode; right?: boolean }) {
  return (
    <th
      scope="col"
      className={`border-b border-slate-200 py-2 text-xs font-medium text-slate-500 pl-4 first:pl-0 ${right ? "text-right" : "text-left"}`}
    >
      {children}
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
    <td
      className={`border-b border-slate-100 py-1.5 text-sm ${right ? "pl-4 text-right tabular-nums first:pl-0" : "pl-4 first:pl-0"} ${strong ? "font-medium text-slate-900" : "text-slate-700"}`}
    >
      {children}
    </td>
  );
}
